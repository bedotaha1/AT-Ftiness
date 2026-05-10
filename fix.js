import fs from 'fs';

['src/App.jsx','src/AdminDashboard.jsx','src/ClientPortal.jsx'].forEach(f => {
  let lines = fs.readFileSync(f, 'utf8').split('\n');
  let newLines = [];
  
  for(let i=0; i<lines.length; i++) {
    let skip = false;
    
    // If the line is an injected hook
    if (lines[i].trim() === 'const { t } = useTranslation();') {
      // Check surrounding lines for an existing hook
      for (let j = Math.max(0, i-3); j <= Math.min(lines.length-1, i+3); j++) {
        if (i !== j && (lines[j].includes('useTranslation()') || lines[j].includes('useTranslation'))) {
          skip = true;
          break;
        }
      }
    }
    
    if (!skip) {
      newLines.push(lines[i]);
    }
  }
  fs.writeFileSync(f, newLines.join('\n'));
  console.log('Fixed duplicates in', f);
});
