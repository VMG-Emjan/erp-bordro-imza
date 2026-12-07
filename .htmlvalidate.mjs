// html-validate config for the Apps Script pages.
// Three rules of the "standard" preset are switched off because they do not fit HtmlService pages:
export default {
  extends: ['html-validate:standard'],
  rules: {
    // The page title comes from HtmlService (doGet().setTitle(), showModalDialog/showSidebar titles),
    // so the files themselves have no <title>.
    'element-required-content': 'off',
    // <html lang> is missing in Bol.html / Gonder.html (sidebar and dialog inside Google Sheets) and in
    // the generated sample record; kept as in the deployed app.
    'element-required-attributes': 'off',
    // Imza.html's download <a> gets its href at runtime (indirLink.href = url) before it is shown.
    'attribute-misuse': 'off',
  },
};
