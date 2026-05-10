import fs from 'fs';

const files = ['src/AdminDashboard.jsx', 'src/App.jsx', 'src/ClientPortal.jsx'];

for (const f of files) {
  let content = fs.readFileSync(f, 'utf8');
  
  // First, strip all existing occurrences to avoid duplicates
  content = content.replace(/\s*const \{ t \} = useTranslation\(\);/g, '');
  content = content.replace(/\s*const \{ lang, changeLanguage, t \} = useTranslation\(\);/g, '');

  content = content.replace(/((?:export\s+)?function\s+([A-Z][a-zA-Z0-9_]*)\s*\([^)]*\)\s*{)/g, (match, p1, name) => {
    // For AdminProfileTab, we need full hook
    if (name === 'AdminProfileTab' || name === 'ProfileModal') {
      return p1 + '\n  const { lang, changeLanguage, t } = useTranslation();';
    }
    return p1 + '\n  const { t } = useTranslation();';
  });
  
  fs.writeFileSync(f, content);
  console.log('Injected hooks into', f);
}
