import type { Preview } from '@storybook/react';
import '../src/app/globals.css';

const preview: Preview = {
  parameters: {
    controls: { expanded: true },
    viewport: {
      viewports: {
        field320: {
          name: 'Field Android 320px',
          styles: { width: '320px', height: '640px' },
        },
        field390: {
          name: 'Field Android 390px',
          styles: { width: '390px', height: '844px' },
        },
      },
    },
  },
};

export default preview;
