import fs from 'fs';

// Read translations.jsx manually since it's JSX and might throw if imported as module in raw node without babel
const tFile = fs.readFileSync('src/translations.jsx', 'utf-8');
const match = tFile.match(/export const arDict = ({[\s\S]*?});/);
let arDict = {};
if (match) {
  // Dangerously evaluate the dictionary string into an object to extract keys
  arDict = eval('(' + match[1] + ')');
}

const keys = Object.keys(arDict).sort((a,b) => b.length - a.length); // replace longer strings first

const files = ['src/AdminDashboard.jsx', 'src/ClientPortal.jsx', 'src/App.jsx'];

for (const file of files) {
  let content = fs.readFileSync(file, 'utf-8');
  let matchCount = 0;
  
  for (const key of keys) {
    const escapedKey = key.replace(/([.*+?^=!:${}()|\[\]\/\\])/g, "\\$1");
    
    // 1. > Text <
    const regex1 = new RegExp(`>(\\s*)${escapedKey}(\\s*)<`, 'g');
    content = content.replace(regex1, (m, g1, g2) => {
      matchCount++;
      return `>${g1}{t("${key}")}${g2}<`;
    });
    
    // 2. placeholder="Text"
    const regex2 = new RegExp(`placeholder="${escapedKey}"`, 'g');
    content = content.replace(regex2, (m) => {
      matchCount++;
      return `placeholder={t("${key}")}`;
    });
    
    // 3. label="Text"
    const regex3 = new RegExp(`label="${escapedKey}"`, 'g');
    content = content.replace(regex3, (m) => {
      matchCount++;
      return `label={t("${key}")}`;
    });
    
    // 4. "Text" -> {t("Text")} inside curly braces or tags where applicable
    // (We will stick to just >Text< and props to avoid destroying actual code like classNames)
  }
  
  fs.writeFileSync(file, content);
  console.log(`Replaced ${matchCount} strings in ${file}`);
}
