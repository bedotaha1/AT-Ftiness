import fs from 'fs';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://ykuukkxgfmkcabasxmob.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlrdXVra3hnZm1rY2FiYXN4bW9iIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMwMzQ5MTMsImV4cCI6MjA4ODYxMDkxM30.UFJemHxNpyi1atIl-Xf4yCVOk8l38HBmY4_7C6TPSQw';
const supabase = createClient(supabaseUrl, supabaseKey);

const txt1 = fs.readFileSync('src/assets/ingredients.csv', 'utf-8');
const txt2 = fs.readFileSync('src/assets/ingredients2.csv', 'utf-8');
const lines1 = txt1.split('\n').filter(l => l.trim().length > 0);
const lines2 = txt2.split('\n').filter(l => l.trim().length > 0);
const lines = [...lines1, ...lines2];

const data = [];
for (let i = 1; i < lines.length; i++) {
  // Simple CSV parse safely since no commas inside values in this dataset
  const parts = lines[i].split(',');
  if (parts.length < 9) continue;
  
  data.push({
    name: parts[0].trim(),
    brand_name: parts[1].trim() === 'Generic' ? null : parts[1].trim(),
    category: parts[2].trim(),
    calories_per_100g: parseFloat(parts[3]) || 0,
    protein_per_100g: parseFloat(parts[4]) || 0,
    carbs_per_100g: parseFloat(parts[5]) || 0,
    fat_per_100g: parseFloat(parts[6]) || 0,
    fiber_per_100g: parseFloat(parts[7]) || 0,
    sugar_per_100g: parseFloat(parts[8]) || 0,
    serving_size: 100,
    serving_unit: 'g',
    grams_per_serving: 100,
    verified: false // Will repurposed as 'Most Used' flag
  });
}

async function seed() {
  console.log(`Parsed ${data.length} ingredients to seed.`);
  
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'bedotaha11@gmail.com',
    password: 'admin123'
  });
  if (authErr) {
    console.error('Login failed:', authErr.message);
    return;
  }
  console.log('Logged in as Admin successfully.');

  const chunkSize = 100;
  let successCount = 0;
  for (let i = 0; i < data.length; i += chunkSize) {
    const chunk = data.slice(i, i + chunkSize);
    const { error } = await supabase.from('ingredients').insert(chunk);
    if (error) {
      console.error('Error inserting chunk:', error);
    } else {
      successCount += chunk.length;
      console.log(`Inserted ${successCount} / ${data.length}`);
    }
  }
  console.log('Seeding complete.');
}

seed();
