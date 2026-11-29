const formats = ['docx', 'xlsx', 'pptx'];
export const exportTools = formats.map((format) => ({
  id: 'pdf-' + format,
  titleKey: 'reverse.' + format + 'Title',
  descriptionKey: 'reverse.' + format + 'Description',
  category: 'convert',
  input: 'pdf',
  multiple: false,
  explicit: true,
  engine: 'officeExport',
}));

export const exportSchemas = Object.fromEntries(
  formats.map((format) => [
    'pdf-' + format,
    [
      {
        name: 'range',
        component: 'TextInput',
        labelKey: 'fields.range',
        value: '',
        placeholderKey: 'fields.rangePlaceholder',
        hintKey: 'fields.rangeHint',
      },
      {
        name: 'ocrMode',
        component: 'Dropdown',
        labelKey: 'reverse.source',
        value: 'off',
        items: [
          { value: 'off', labelKey: 'reverse.textLayer' },
          { value: 'auto', labelKey: 'reverse.recognize' },
        ],
      },
      {
        name: 'language',
        component: 'Dropdown',
        labelKey: 'advanced.ocrLanguage',
        value: 'chi_tra',
        visibleWhen: { ocrMode: 'auto' },
        items: [
          { value: 'chi_tra', labelKey: 'advanced.traditional' },
          { value: 'eng', labelKey: 'advanced.english' },
          { value: 'jpn', labelKey: 'advanced.japanese' },
        ],
      },
      { component: 'Text', textKey: 'reverse.' + format + 'Help' },
    ],
  ]),
);
