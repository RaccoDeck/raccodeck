export interface GuideScreenshotAsset {
  alt: string;
  fileName: string;
  kind: 'synthetic' | 'live-redacted';
  title: string;
}

export const bundledGuideScreenshots: readonly GuideScreenshotAsset[] = [
  {
    alt: 'Sanitized Command Center screenshot with no NetSuite record data',
    fileName: 'command-center-redacted.svg',
    kind: 'synthetic',
    title: 'Command Center shell',
  },
  {
    alt: 'Sanitized Redwood-style Options screenshot with no NetSuite record data',
    fileName: 'options-redwood-redacted.svg',
    kind: 'synthetic',
    title: 'Redwood-style options',
  },
  {
    alt: 'Sanitized Field Option Inspector screenshot with no NetSuite record data',
    fileName: 'field-option-inspector-redacted.svg',
    kind: 'synthetic',
    title: 'Field option inspector',
  },
  {
    alt: 'Sanitized guided UAT checklist screenshot with no NetSuite record data',
    fileName: 'uat-checklist-redacted.svg',
    kind: 'synthetic',
    title: 'Guided UAT checklist',
  },
];
