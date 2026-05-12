import fs from 'fs';
import path from 'path';

function generateSeed() {
  const inputFilePath = path.join(process.cwd(), 'src', 'assets', 'ingredients.txt');
  const outputFilePath = path.join(process.cwd(), 'seed_ingredients.sql');

  if (!fs.existsSync(inputFilePath)) {
    console.error('File not found:', inputFilePath);
    return;
  }

  const content = fs.readFileSync(inputFilePath, 'utf-8');
  const lines = content.split(/\r?\n/).filter(line => line.trim() !== '');

  // Skip the header
  const dataLines = lines.slice(1);

  const inserts = [];
  
  // Format: Food Name (English),Food Name (Arabic),Brand Name,Category,Calories (kcal),Protein (g),Carbs (g),Fat (g),Fiber (g),Sugar (g),Common Score
  for (const line of dataLines) {
    const parts = line.split(',');
    if (parts.length >= 11) {
      const name_en = parts[0].replace(/'/g, "''").trim();
      const name_ar = parts[1].replace(/'/g, "''").trim();
      const brand_name = parts[2].replace(/'/g, "''").trim();
      const category = parts[3].replace(/'/g, "''").trim();
      const calories = parseFloat(parts[4]) || 0;
      const protein = parseFloat(parts[5]) || 0;
      const carbs = parseFloat(parts[6]) || 0;
      const fat = parseFloat(parts[7]) || 0;
      const fiber = parseFloat(parts[8]) || 0;
      const sugar = parseFloat(parts[9]) || 0;
      const common_score = parseInt(parts[10]) || 0;

      inserts.push(`('${name_en}', '${name_ar}', '${brand_name}', '${category}', ${calories}, ${protein}, ${carbs}, ${fat}, ${fiber}, ${sugar}, ${common_score})`);
    }
  }

  const tableSetupSql = `-- Drop the old table and recreate
DROP TABLE IF EXISTS public.ingredients;

CREATE TABLE public.ingredients (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  brand_name TEXT,
  category TEXT,
  calories NUMERIC,
  protein NUMERIC,
  carbs NUMERIC,
  fat NUMERIC,
  fiber NUMERIC,
  sugar NUMERIC,
  common_score INTEGER,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.ingredients ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read ingredients." 
ON public.ingredients FOR SELECT 
USING (true);

CREATE POLICY "Admins can manage ingredients." 
ON public.ingredients FOR ALL 
USING (public.is_admin());

GRANT ALL ON TABLE public.ingredients TO authenticated, anon;

`;

  const chunkSize = 4000;
  const numChunks = Math.ceil(inserts.length / chunkSize);

  for (let i = 0; i < numChunks; i++) {
    const chunkInserts = inserts.slice(i * chunkSize, (i + 1) * chunkSize);
    
    let sql = '';
    // Only the first chunk gets the table setup and drop commands
    if (i === 0) {
      sql += tableSetupSql;
    }
    
    sql += `-- Insert Data Part ${i + 1}
INSERT INTO public.ingredients (name_en, name_ar, brand_name, category, calories, protein, carbs, fat, fiber, sugar, common_score) VALUES
${chunkInserts.join(',\n')};
`;

    const chunkOutputFilePath = path.join(process.cwd(), `seed_ingredients_part${i + 1}.sql`);
    fs.writeFileSync(chunkOutputFilePath, sql, 'utf-8');
    console.log(`Successfully generated ${chunkOutputFilePath} with ${chunkInserts.length} records.`);
  }
}

generateSeed();
