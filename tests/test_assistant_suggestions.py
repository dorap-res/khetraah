import json
from io import BytesIO

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from khetraah_api.main import create_app
from khetraah_assistant.prompts import LANGUAGES, system_message
from khetraah_assistant.suggestions import sanitize, split_reply

QUESTION = "Which crop is it?"
CROPS = ["Tomato", "Onion", "Wheat"]


@pytest.mark.parametrize(
    "line",
    [
        "Options: Tomato | Onion | Wheat",
        "options: Tomato | Onion | Wheat",
        "OPTIONS : Tomato | Onion | Wheat",
        "Option: Tomato | Onion | Wheat",
        "Choices: Tomato | Onion | Wheat",
        "Suggestions: Tomato | Onion | Wheat",
        "- Options: Tomato | Onion | Wheat",
        "* Options: Tomato | Onion | Wheat",
        "• Options: Tomato | Onion | Wheat",
        "**Options:** Tomato | Onion | Wheat",
        "- **Options**: Tomato | Onion | Wheat",
        "Options：Tomato | Onion | Wheat",
        "Options - Tomato | Onion | Wheat",
        "Options: Tomato / Onion / Wheat",
        "Options: Tomato • Onion • Wheat",
        "Options: Tomato; Onion; Wheat",
        'Options: [Tomato] | "Onion" | **Wheat**.',
    ],
)
def test_options_line_labels_separators_and_lists(line):
    assert split_reply(f"{QUESTION}\n{line}") == (QUESTION, CROPS)


@pytest.mark.parametrize(
    ("text", "reply", "options"),
    [
        ("कोणते पीक आहे?\nपर्याय: टोमॅटो | कांदा | ऊस", "कोणते पीक आहे?", ["टोमॅटो", "कांदा", "ऊस"]),
        ("फुले आली आहेत का?\n- पर्याय - होय | नाही", "फुले आली आहेत का?", ["होय", "नाही"]),
        ("कौन सी फसल है?\nविकल्प: टमाटर | प्याज | गेहूं", "कौन सी फसल है?", ["टमाटर", "प्याज", "गेहूं"]),
        ("क्या फूल आ गए हैं?\n**विकल्प：** हाँ / नहीं", "क्या फूल आ गए हैं?", ["हाँ", "नहीं"]),
    ],
)
def test_marathi_and_hindi_labels(text, reply, options):
    assert split_reply(text) == (reply, options)


def test_pipe_takes_precedence_over_other_separators():
    text = "Is the soil wet?\nOptions: Yes / wet | No; dry"
    assert split_reply(text) == ("Is the soil wet?", ["Yes / wet", "No; dry"])


def test_only_the_last_line_is_removed_and_trailing_whitespace_stripped():
    text = "Water at the base.\r\n\r\nWhich crop?\r\nOptions: Tomato | Onion\r\n  \n"
    assert split_reply(text) == ("Water at the base.\r\n\r\nWhich crop?", ["Tomato", "Onion"])


@pytest.mark.parametrize(
    "text",
    [
        "Water early in the morning.  ",
        "",
        "   ",
        "Options: Tomato | Onion\nTell me which one.",
        "Optional: add mulch | compost",
        "My options: Tomato | Onion",
        # A sentence after a label is advice, not answers, so it stays visible.
        "Mulch keeps moisture in.\nSuggestion: cover the beds with dry straw before the hot sun",
    ],
)
def test_text_without_an_options_line_is_unchanged(text):
    assert split_reply(text) == (text, [])


def test_a_reply_that_is_only_an_options_line_is_kept():
    assert split_reply("  Options: Tomato | Onion \n") == ("Options: Tomato | Onion", [])


def test_an_empty_options_line_is_removed():
    assert split_reply(f"{QUESTION}\nOptions:") == (QUESTION, [])
    assert split_reply(f"{QUESTION}\nOptions: | |") == (QUESTION, [])


def test_dedupes_drops_an_echo_of_the_reply_and_keeps_four():
    text = "Tomato\nOptions: tomato | Onion | ONION | Wheat | Rice | Maize | Cotton"
    assert split_reply(text) == ("Tomato", ["Onion", "Wheat", "Rice", "Maize"])


def test_unsafe_options_are_dropped_and_their_line_removed():
    text = f"{QUESTION}\nOptions: Tomato | Book 4 workers | Call 98765 43210 | Pay ₹500 | x.in"
    assert split_reply(text) == (QUESTION, ["Tomato"])
    assert split_reply(f"{QUESTION}\nOptions: Book now | Cancel") == (QUESTION, [])


@pytest.mark.parametrize(
    "segment",
    [
        "Options: Tomato | Onion | Wheat",
        "options: Tomato | Onion | Wheat",
        "Choices: Tomato | Onion | Wheat",
        "Suggestions: Tomato | Onion | Wheat",
        "**Options:** Tomato | Onion | Wheat",
        "**Options**: Tomato | Onion | Wheat",
        "_Options:_ Tomato | Onion | Wheat",
        "Options：Tomato | Onion | Wheat",
        "Options - Tomato | Onion | Wheat",
        "Options: Tomato ｜ Onion ｜ Wheat",
        'Options: [Tomato] | "Onion" | **Wheat**.',
        "Options: Tomato | Onion | Wheat  \n\n \t\n",
    ],
)
def test_inline_options_at_the_end_of_the_last_line(segment):
    assert split_reply(f"{QUESTION} {segment}") == (QUESTION, CROPS)


@pytest.mark.parametrize("mark", ["?", ".", "!", "।", "॥", ":", "…"])
@pytest.mark.parametrize("gap", ["", " ", "  ", "\u00a0"])
def test_inline_options_follow_a_sentence_ending_mark(mark, gap):
    text = f"Water at the base.\nTell me the crop{mark}{gap}Options: Tomato | Onion | Wheat"
    assert split_reply(text) == (f"Water at the base.\nTell me the crop{mark}", CROPS)


@pytest.mark.parametrize(
    ("text", "reply", "options"),
    [
        (
            "To guide you better, I need one detail: what is your soil type? "
            "Options: loamy | sandy | clay | black cotton",
            "To guide you better, I need one detail: what is your soil type?",
            ["loamy", "sandy", "clay", "black cotton"],
        ),
        ("**Which crop is it?** Options: Tomato | Onion | Wheat", "**Which crop is it?**", CROPS),
        (
            "**Which crop is it?** **Options:** Tomato | Onion | Wheat",
            "**Which crop is it?**",
            CROPS,
        ),
        ("मिट्टी कैसी है? विकल्प: दोमट | रेतीली | काली", "मिट्टी कैसी है?", ["दोमट", "रेतीली", "काली"]),
        ("फसल का नाम बताइए। **विकल्प:** टमाटर | प्याज", "फसल का नाम बताइए।", ["टमाटर", "प्याज"]),
        ("माती कोणती आहे? पर्याय: हलकी | मध्यम | भारी", "माती कोणती आहे?", ["हलकी", "मध्यम", "भारी"]),
        ("पिकाचे नाव सांगा।पर्याय - टोमॅटो | कांदा | ऊस", "पिकाचे नाव सांगा।", ["टोमॅटो", "कांदा", "ऊस"]),
    ],
)
def test_inline_options_in_english_hindi_and_marathi(text, reply, options):
    assert split_reply(text) == (reply, options)


@pytest.mark.parametrize(
    ("text", "reply"),
    [
        (
            "Is the crop flowering? Suggestion: check the lower leaves. Options: Yes | No",
            "Is the crop flowering? Suggestion: check the lower leaves.",
        ),
        # The line starts with a label too, but only its end is the list.
        (
            "Water at the base.\nSuggestion: check the lower leaves. Is it flowering? Options: Yes | No",
            "Water at the base.\nSuggestion: check the lower leaves. Is it flowering?",
        ),
    ],
)
def test_only_the_last_label_on_the_line_opens_inline_options(text, reply):
    assert split_reply(text) == (reply, ["Yes", "No"])


@pytest.mark.parametrize(
    "text",
    [
        # Prose about options, with no pipe.
        "There are two options: irrigate now or wait.",
        "Water the beds today. Options: irrigate or wait.",
        # A label inside a sentence, not after a sentence-ending mark.
        "There are two options: drip | flood.",
        "Which crop is it Options: Tomato | Onion",
        # More sentences after the label mean it sits mid-paragraph.
        "Is the soil wet? Options: Yes | No. Then water in the evening.",
        "मिट्टी गीली है? विकल्प: हाँ | नहीं। फिर शाम को पानी दें।",
        "Is the soil wet? Options: Yes | No\nWater in the evening.",
        # Sentence-sized answers are advice, as on an options line of their own.
        "Is it dry? Suggestions: water the beds early in the morning | cover them with dry straw",
    ],
)
def test_text_without_inline_options_is_unchanged(text):
    assert split_reply(text) == (text, [])


@pytest.mark.parametrize(
    "text", ["? Options: Tomato | Onion", "**?** Options: Tomato | Onion", "। विकल्प: टमाटर | प्याज"]
)
def test_inline_options_with_no_reply_before_them_are_kept(text):
    assert split_reply(text) == (text, [])


def test_inline_options_are_deduped_against_the_reply_and_capped_at_four():
    text = "Is it wet? Options: Is it wet? | yes | YES | No | Not sure | Partly | Dry"
    assert split_reply(text) == ("Is it wet?", ["yes", "No", "Not sure", "Partly"])


def test_unsafe_inline_options_are_dropped_and_their_segment_removed():
    text = f"{QUESTION} Options: Tomato | Book 4 workers | Call 98765 43210 | Pay ₹500 | x.in"
    assert split_reply(text) == (QUESTION, ["Tomato"])
    # A label and pipes mark a list, so it goes even when no option is safe to offer.
    assert split_reply(f"{QUESTION} Options: Book now | Cancel") == (QUESTION, [])
    assert split_reply(f"{QUESTION} **Options:** | |") == (QUESTION, [])


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ('"Tomato"', "Tomato"),
        ("“Yes”", "Yes"),
        ("'No'", "No"),
        ("[Onion]", "Onion"),
        ("(Early stage)", "Early stage"),
        ("**Flowering**", "Flowering"),
        ("`Wheat`", "Wheat"),
        ("_Rice_", "Rice"),
        ("- Cotton", "Cotton"),
        ("• Sugarcane", "Sugarcane"),
        ("1. Maize", "Maize"),
        ("  Not   sure  ", "Not sure"),
        ("Yes.", "Yes"),
        ("Don't know", "Don't know"),
        ("Tomato\u200b", "Tomato"),
        ("टोमॅटो", "टोमॅटो"),
        ("फुलोरा अवस्था", "फुलोरा अवस्था"),
        ("हाँ", "हाँ"),
        ("नहीं", "नहीं"),
        ("Green gram", "Green gram"),
        ("2 to 3 weeks", "2 to 3 weeks"),
        ("15-20 days", "15-20 days"),
        ("IR64", "IR64"),
        ("GW496", "GW496"),
        # English words match on word boundaries.
        ("Sharecropping", "Sharecropping"),
        ("Two hours ago", "Two hours ago"),
        ("Callus formed", "Callus formed"),
        # The rupee abbreviation is not matched inside other words.
        ("रुजलेली रोपे", "रुजलेली रोपे"),
        ("x" * 32, "x" * 32),
        ("one two three four", "one two three four"),
    ],
)
def test_sanitize_keeps_short_factual_answers(raw, clean):
    assert sanitize(raw) == clean


@pytest.mark.parametrize(
    "raw", ["", "   ", "**", "...", "x" * 33, "one two three four five", "<answer 1>", "answer 2"]
)
def test_sanitize_rejects_empty_oversized_and_placeholder_options(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize(
    "raw",
    [
        "http://krishi.example",
        "https://x.in/a",
        "See www.example",
        "krishi.gov.in",
        "agri.com",
        "x.in",
        "farmer@example.com",
        "@helpline",
        "ｗｗｗ．ｘ．ｃｏｍ",
    ],
)
def test_sanitize_rejects_links_emails_and_handles(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize(
    "raw",
    [
        "98765 43210",
        "98765-43210",
        "+91 98765 43210",
        "9876.543.210",
        "1234 5678 9012",
        "१२३४५",
        "12345",
        "ABCDE1234F",
        "abcde1234f",
        "ABCDE 1234 F",
        "MH12AB1234",
        "ABC123",
    ],
)
def test_sanitize_rejects_phone_numbers_and_identifiers(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize(
    "raw",
    [
        "₹500",
        "Rs 500",
        "Rs.500",
        "Rs500",
        "500rs",
        "INR 200",
        "200 rupees",
        "$5",
        "रु 500",
        "रु. ५००",
        "५०० रुपये",
        "200 रुपए",
    ],
)
def test_sanitize_rejects_money(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize(
    "raw",
    [
        "10 ml",
        "10ml per pump",
        "2 litre",
        "1 liter",
        "1 ltr",
        "2 g/l",
        "5 gm",
        "0.5%",
        "50 kg",
        "10 मिली",
        "2 लीटर",
        "5 ग्राम",
    ],
)
def test_sanitize_rejects_dosages_and_measures(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize(
    "raw",
    [
        "Book now",
        "Booking",
        "Booked",
        "Confirm",
        "Approve it",
        "Submit",
        "Send photo",
        "Cancel",
        "Pay later",
        "Payment",
        "Loan",
        "Credit",
        "Delete",
        "Withdraw",
        "Share",
        "Call me",
        "Register",
        "Ｂｏｏｋ",
        "bo\u200bok",
    ],
)
def test_sanitize_rejects_english_actions(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize(
    "raw",
    [
        "बुक करें",
        "बुकिंग",
        "पक्का",
        "पुष्टि करें",
        "मंजूर",
        "मंज़ूर",
        "भेजें",
        "रद्द करें",
        "भुगतान",
        "कर्ज",
        "ऋण",
        "लोन",
        "हटाएं",
        "हटाएँ",
        "कॉल करें",
    ],
)
def test_sanitize_rejects_hindi_actions(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize(
    "raw", ["बुक करा", "पक्का करा", "मंजूर करा", "पाठवा", "रद्द करा", "कर्ज हवे", "हटवा", "कॉल करा"]
)
def test_sanitize_rejects_marathi_actions(raw):
    assert sanitize(raw) is None


@pytest.mark.parametrize("locale", sorted(LANGUAGES))
def test_prompt_asks_for_options_only_in_text_chats(locale):
    chat, photos = system_message(locale, False), system_message(locale, True)
    assert "Options: <answer 1> | <answer 2> | <answer 3>." in chat
    assert f"written in {LANGUAGES[locale]}." in chat
    assert chat.endswith("Do not add an Options line when you are not asking a question.")
    assert photos.endswith(" Do not add an Options line.") and "<answer 1>" not in photos
    for sentence in (
        f"Reply in {LANGUAGES[locale]} in plain text, in under 120 words.",
        "Never request personal or financial identifiers.",
        "Do not prescribe pesticide dosages.",
        "Refer safety critical decisions to a local qualified expert.",
    ):
        assert sentence in chat and sentence in photos
    assert "Do not diagnose from photos." in photos


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("KHETRAAH_AI_PROVIDER", "sarvam")
    for key in ("SARVAM_API_KEY", "KHETRAAH_CONTENT_DIR", "KHETRAAH_DEVICE_VOICE"):
        monkeypatch.delenv(key, raising=False)
    with TestClient(create_app()) as browser:
        yield browser


def grant(client, scope):
    assert client.post("/api/v1/auth/session", json={"invite_code": "KHED-FARMER-01"}).is_success
    config = client.get("/api/v1/assistant/ui").json()
    result = client.post(
        "/api/v1/consents", json={**config["consent"], "locale": "en-IN", "field_scope": scope}
    )
    assert result.is_success, result.text
    return result.json()["consent_id"]


def model_replies(monkeypatch, content):
    """Answer every Sarvam chat call with `content` and record the system prompts sent."""
    prompts = []

    async def send(self, request, **kwargs):
        assert request.url.path == "/v2/chat/completions"
        prompts.append(json.loads(await request.aread())["messages"][0]["content"])
        return httpx.Response(
            200, request=request, json={"choices": [{"message": {"content": content}}]}
        )

    monkeypatch.setenv("SARVAM_API_KEY", "test-only")
    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    return prompts


def context(permission, locale="en-IN"):
    return {
        "locale": locale,
        "consent_id": permission,
        "messages": [{"role": "user", "content": "When should I water?"}],
    }


def test_chat_returns_the_reply_and_safe_suggestions(client, monkeypatch):
    permission = grant(client, ["messages"])
    prompts = model_replies(
        monkeypatch, f"Water at the base.\n{QUESTION}\nOptions: Tomato | Onion | Book 4 workers"
    )
    result = client.post("/api/v1/assistant/chat", json=context(permission))
    assert result.json() == {
        "reply": f"Water at the base.\n{QUESTION}",
        "suggestions": ["Tomato", "Onion"],
    }
    assert result.headers["cache-control"] == "no-store"
    assert "Options: <answer 1>" in prompts[0] and "written in English." in prompts[0]


def test_chat_without_options_keeps_the_exact_reply_shape(client, monkeypatch):
    permission = grant(client, ["messages"])
    model_replies(monkeypatch, "Water early in the morning.")
    result = client.post("/api/v1/assistant/chat", json=context(permission, "mr-IN"))
    assert result.json() == {"reply": "Water early in the morning."}


def test_injected_unsafe_options_are_never_offered(client, monkeypatch):
    permission = grant(client, ["messages"])
    model_replies(
        monkeypatch,
        f"{QUESTION}\nOptions: Call 98765 43210 | Pay ₹500 at www.x.in | Confirm booking",
    )
    result = client.post("/api/v1/assistant/chat", json=context(permission))
    assert result.json() == {"reply": QUESTION}


def test_chat_turns_inline_options_into_suggestions(client, monkeypatch):
    permission = grant(client, ["messages"])
    model_replies(
        monkeypatch,
        "Water at the base.\nWhat is your soil type? **Options:** loamy | sandy | Book now\n\n",
    )
    result = client.post("/api/v1/assistant/chat", json=context(permission))
    assert result.json() == {
        "reply": "Water at the base.\nWhat is your soil type?",
        "suggestions": ["loamy", "sandy"],
    }


def photo(color):
    raw = BytesIO()
    Image.new("RGB", (16, 16), color).save(raw, format="PNG")
    return ("files", ("photo", raw.getvalue(), "image/png"))


def test_photo_answers_strip_the_options_line_and_never_suggest(client, monkeypatch):
    permission = grant(client, ["messages", "images"])
    prompts = model_replies(
        monkeypatch, "Photo 2 looks drier than Photo 1.\nOptions: Tomato | Onion"
    )
    result = client.post(
        "/api/v1/assistant/photos",
        data={"context": json.dumps(context(permission, "hi-IN"))},
        files=[photo("red"), photo("blue")],
    )
    assert result.json() == {"reply": "Photo 2 looks drier than Photo 1.", "image_count": 2}
    assert prompts[0].endswith("Do not add an Options line.") and "Hindi" in prompts[0]


def test_photo_answers_strip_inline_options_and_never_suggest(client, monkeypatch):
    permission = grant(client, ["messages", "images"])
    model_replies(
        monkeypatch, "Photo 2 looks drier than Photo 1. Is the soil wet? Options: Yes | No"
    )
    result = client.post(
        "/api/v1/assistant/photos",
        data={"context": json.dumps(context(permission, "hi-IN"))},
        files=[photo("red"), photo("blue")],
    )
    assert result.json() == {
        "reply": "Photo 2 looks drier than Photo 1. Is the soil wet?",
        "image_count": 2,
    }


@pytest.mark.parametrize(
    ("value", "expected"), [(None, True), ("1", True), ("0", False), (" 0 ", False)]
)
def test_ui_reports_the_device_voice_switch(client, monkeypatch, value, expected):
    if value is not None:
        monkeypatch.setenv("KHETRAAH_DEVICE_VOICE", value)
    assert client.get("/api/v1/assistant/ui").json()["device_voice"] is expected


@pytest.mark.parametrize(
    "point",
    ["- Check the weather before Monday.", "2. Water at dawn.", "• पानी दें।", "१. पाने तपासा."],
)
def test_options_after_a_point_with_no_question_offer_nothing(point):
    # Live answers often closed a list of points with a menu nobody asked for.
    text = f"Book workers in Plan a crew.\n{point}\nOptions: Proceed | Reschedule"
    assert split_reply(text) == (f"Book workers in Plan a crew.\n{point}", [])
    inline = f"Book workers in Plan a crew.\n{point} Options: Proceed | Reschedule"
    assert split_reply(inline) == (f"Book workers in Plan a crew.\n{point}", [])


@pytest.mark.parametrize(
    ("text", "options"),
    [
        ("- Water at dawn.\nWhich crop is it?\nOptions: Soybean | Onion", ["Soybean", "Onion"]),
        ("- Is the field irrigated?\nOptions: Yes | No", ["Yes", "No"]),
        ("- पानी दें।\nफसल का नाम बताइए।\nOptions: टमाटर | प्याज", ["टमाटर", "प्याज"]),
    ],
)
def test_a_question_or_request_after_the_points_keeps_its_answers(text, options):
    assert split_reply(text)[1] == options


def test_options_written_above_their_question_are_still_offered():
    text = (
        "Sow after the first steady rains.\n- Keep the rows wide.\n"
        "Options: Soybean | Cotton | Onion\nWhat crop are you planting?"
    )
    reply, options = split_reply(text)
    assert (
        reply
        == "Sow after the first steady rains.\n- Keep the rows wide.\nWhat crop are you planting?"
    )
    assert options == ["Soybean", "Cotton", "Onion"]
    assert split_reply("Options: Yes | No\n\nIs it irrigated?") == (
        "Is it irrigated?",
        ["Yes", "No"],
    )


@pytest.mark.parametrize(
    "text",
    [
        "Options: Yes | No\nWater at dawn.",
        "Options: Yes | No\n- Is it irrigated?",
        "Options: water early in the morning | cover the beds with straw\nWhich crop?",
    ],
)
def test_options_above_a_statement_or_advice_stay_as_written(text):
    assert split_reply(text) == (text, [])


@pytest.mark.parametrize(
    "tail",
    [
        "\nOptions: Whiteflies are visible on the undersides | Leaves have brown spots too",
        " Options: Whiteflies are visible on the undersides | Leaves have brown spots too",
        "\nविकल्प: पत्तों के नीचे सफेद मक्खी दिख रही है | पत्तों पर भूरे धब्बे भी हैं",
    ],
)
def test_long_items_under_options_leave_the_reply_unoffered(tail):
    # Seen live: the answer list the prompt asks for, misused with sentence-sized items.
    reply = "Curling with yellowing often points to a virus spread by whiteflies."
    assert split_reply(reply + tail) == (reply, [])
