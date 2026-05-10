import fs from 'fs';

try {
  let cp = fs.readFileSync('src/ClientPortal.jsx', 'utf8');
  if (cp.includes('const { t } = useTranslation()\n  const { t } = useTranslation();')) {
    cp = cp.replace('const { t } = useTranslation()\n  const { t } = useTranslation();', 'const { t } = useTranslation();');
  } else if (cp.includes('const { t } = useTranslation();\n  const { t } = useTranslation()')) {
    cp = cp.replace('const { t } = useTranslation();\n  const { t } = useTranslation()', 'const { t } = useTranslation();');
  }
  // Also catch generic duplicates anywhere in the file
  cp = cp.replace(/(const { t } = useTranslation[\(\);]*\s*){2,}/g, 'const { t } = useTranslation();\n');
  fs.writeFileSync('src/ClientPortal.jsx', cp);
} catch (e) { console.error('CP', e); }

try {
  let ap = fs.readFileSync('src/App.jsx', 'utf8');
  if (!ap.includes('import { useTranslation }')) {
    ap = ap.replace(/import \{.*\} from 'react'/, match => match + "\nimport { useTranslation } from './translations.jsx';");
  }
  // Remove any duplicates in App.jsx just in case
  ap = ap.replace(/(const \{ t \} = useTranslation[\(\);]*\s*){2,}/g, 'const { t } = useTranslation();\n');
  fs.writeFileSync('src/App.jsx', ap);
} catch (e) { console.error('AP', e); }

console.log('Final fixes applied.');
