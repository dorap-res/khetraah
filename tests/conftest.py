import os

# Never read a developer's .env (and its real provider key) into the test process.
os.environ["KHETRAAH_ENV_FILE"] = ""
