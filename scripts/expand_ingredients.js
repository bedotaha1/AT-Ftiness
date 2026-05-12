import fs from 'fs';
import path from 'path';

const inputFilePath = path.join(process.cwd(), 'src', 'assets', 'ingredients.txt');

// Helper to generate random numbers in a range
const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const randFloat = (min, max) => (Math.random() * (max - min) + min).toFixed(1);

const brands = [
  "Juhayna", "Lamar", "Halwani Bros", "Americana", "Koki", "Atyab", "Almarai", "Beyti",
  "KDD", "Hero", "Temmys", "Corona", "El Rashidi El Mizan", "Vitrac", "Dreem", "El Bawadi",
  "Isis", "Rabea", "Lipton", "Nescafé", "Farm Frites", "Rostika", "Chipsy", "Tiger", "Spuds",
  "Bake Rolz", "Todo", "Edita", "Molto", "Bake Stix", "HOHOs", "Twinkies", "Freska", "Mandolin",
  "Samba", "Green Land", "Obour Land", "Domty", "Teama", "Lactel", "Bisco Misr", "Ghandour",
  "Savoy", "Wadi Food", "Harvest", "Rich Bake", "Monginis", "Salé Sucré", "El Abd", "La Poire",
  "Abu Auf", "Imtenan", "Al Doha", "El Arosa", "Fine Foods", "Knorr", "Maggi", "Heinz", "Crystal",
  "Arma", "Afiya", "Fern", "Rotana", "Dina Farms", "Seoudi", "Gourmet", "Spinneys", "Carrefour",
  "BIM", "Kazyon", "Fathallah", "Awlad Ragab", "Metro", "Kheir Zaman", "Danone",
  "Nestlé", "Puck", "President", "Bavaria", "Cadbury", "Galaxy", "Oreo", "Bisco Misr",
  "El Rashidi El Asly", "Wadi Food", "Heinz", "Bake Stix", "El Maleka", "Italiano",
  "Al Doha", "El Arosa", "Lipton", "Rabea", "Juhayna", "Almarai", "Beyti", "Lamar",
  "Schweppes", "Fayrouz", "Birell", "Amstel", "Sidi Hisham", "El Sham", "Knorr",
  "Maggi", "Fine Foods", "Halwani", "Atyab", "Koki", "Meatland", "National",
  "El Marai", "Pillsbury", "Green Land", "Obour Land", "Domty", "Teama"
];

const categories = ["Protein", "Carb", "Fat", "Dairy", "Vegetable", "Fruit", "Snack", "Beverage", "Condiment", "Soup", "Dish", "Sweet"];

const baseItems = [
  { en: "Koshari", ar: "كشري", cat: "Dish", cal: 400, p: 12, c: 70, f: 8 },
  { en: "Hawawshi", ar: "حواوشي", cat: "Dish", cal: 450, p: 20, c: 45, f: 22 },
  { en: "Molokhia", ar: "ملوخية", cat: "Soup", cal: 150, p: 6, c: 10, f: 10 },
  { en: "Macarona Béchamel", ar: "مكرونة بشاميل", cat: "Dish", cal: 600, p: 25, c: 60, f: 30 },
  { en: "Feteer Meshaltet", ar: "فطير مشلتت", cat: "Carb", cal: 500, p: 8, c: 50, f: 30 },
  { en: "Taameya", ar: "طعمية", cat: "Dish", cal: 330, p: 14, c: 32, f: 18 },
  { en: "Ful Medames", ar: "فول مدمس", cat: "Dish", cal: 250, p: 15, c: 35, f: 6 },
  { en: "Shawarma Meat", ar: "شاورما لحم", cat: "Dish", cal: 400, p: 25, c: 35, f: 18 },
  { en: "Shawarma Chicken", ar: "شاورما دجاج", cat: "Dish", cal: 350, p: 28, c: 35, f: 12 },
  { en: "Kofta", ar: "كفتة", cat: "Protein", cal: 250, p: 20, c: 5, f: 17 },
  { en: "Tarb", ar: "طرب", cat: "Protein", cal: 350, p: 18, c: 5, f: 28 },
  { en: "Mahshi Cabbage", ar: "محشي كرنب", cat: "Dish", cal: 180, p: 4, c: 30, f: 5 },
  { en: "Mahshi Vine Leaves", ar: "محشي ورق عنب", cat: "Dish", cal: 220, p: 5, c: 35, f: 8 },
  { en: "Mombar", ar: "ممبار", cat: "Dish", cal: 300, p: 12, c: 35, f: 15 },
  { en: "Besara", ar: "بصارة", cat: "Dish", cal: 200, p: 10, c: 30, f: 5 },
  { en: "Feseekh", ar: "فسيخ", cat: "Protein", cal: 150, p: 20, c: 0, f: 8 },
  { en: "Renga", ar: "رنجة", cat: "Protein", cal: 200, p: 18, c: 0, f: 14 },
  { en: "Sayadeya Fish", ar: "سمك صيادية", cat: "Dish", cal: 350, p: 25, c: 45, f: 8 },
  { en: "Kabab Hella", ar: "كباب حلة", cat: "Protein", cal: 300, p: 25, c: 10, f: 18 },
  { en: "Bamia", ar: "بامية", cat: "Dish", cal: 180, p: 15, c: 15, f: 8 },
  { en: "Torly", ar: "تورلي", cat: "Dish", cal: 150, p: 12, c: 20, f: 5 },
  { en: "Fatta", ar: "فتة", cat: "Dish", cal: 500, p: 25, c: 60, f: 20 },
  { en: "Sabanekh", ar: "سبانخ", cat: "Dish", cal: 130, p: 10, c: 12, f: 6 },
  { en: "Roz Bel Laban", ar: "أرز باللبن", cat: "Sweet", cal: 250, p: 6, c: 45, f: 5 },
  { en: "Om Ali", ar: "أم علي", cat: "Sweet", cal: 400, p: 8, c: 50, f: 20 },
  { en: "Zalabia", ar: "زلابية", cat: "Sweet", cal: 350, p: 4, c: 60, f: 12 },
  { en: "Balah El Sham", ar: "بلح الشام", cat: "Sweet", cal: 400, p: 5, c: 55, f: 18 },
  { en: "White Cheese", ar: "جبنة بيضاء", cat: "Dairy", cal: 250, p: 12, c: 3, f: 20 },
  { en: "Roumi Cheese", ar: "جبنة رومي", cat: "Dairy", cal: 350, p: 20, c: 2, f: 28 },
  { en: "Areesh Cheese", ar: "جبنة قريش", cat: "Dairy", cal: 100, p: 12, c: 4, f: 4 },
  { en: "Mish", ar: "مش", cat: "Dairy", cal: 150, p: 10, c: 5, f: 10 },
  { en: "Sobia", ar: "سوبيا", cat: "Beverage", cal: 120, p: 2, c: 25, f: 1 },
  { en: "Karkadeh", ar: "كركديه", cat: "Beverage", cal: 80, p: 0, c: 20, f: 0 },
  { en: "Sahlab", ar: "سحلب", cat: "Beverage", cal: 150, p: 4, c: 30, f: 2 },
  { en: "Dom Juice", ar: "عصير دوم", cat: "Beverage", cal: 100, p: 0, c: 25, f: 0 },
  { en: "Kharoub", ar: "خروب", cat: "Beverage", cal: 90, p: 0, c: 22, f: 0 },
  { en: "Sugarcane Juice", ar: "عصير قصب", cat: "Beverage", cal: 180, p: 0, c: 45, f: 0 },
  { en: "Mango Juice", ar: "عصير مانجو", cat: "Beverage", cal: 120, p: 1, c: 30, f: 0 },
  { en: "Guava Juice", ar: "عصير جوافة", cat: "Beverage", cal: 100, p: 1, c: 25, f: 0 },
  { en: "Halawa", ar: "حلاوة طحينية", cat: "Sweet", cal: 400, p: 10, c: 50, f: 20 },
  { en: "Tahina", ar: "طحينة", cat: "Condiment", cal: 600, p: 18, c: 20, f: 55 },
  { en: "Black Honey", ar: "عسل أسود", cat: "Sweet", cal: 290, p: 0, c: 75, f: 0 },
  { en: "White Honey", ar: "عسل أبيض", cat: "Sweet", cal: 300, p: 0, c: 80, f: 0 },
  { en: "Fino Bread", ar: "عيش فينو", cat: "Carb", cal: 270, p: 8, c: 50, f: 3 },
  { en: "Baladi Bread", ar: "عيش بلدي", cat: "Carb", cal: 250, p: 10, c: 50, f: 1 },
  { en: "Shami Bread", ar: "عيش شامي", cat: "Carb", cal: 260, p: 8, c: 52, f: 2 },
  { en: "Croissant", ar: "كرواسون", cat: "Carb", cal: 400, p: 8, c: 45, f: 20 },
  { en: "Pâté", ar: "باتيه", cat: "Carb", cal: 350, p: 10, c: 40, f: 18 },
  { en: "Molto", ar: "مولتو", cat: "Snack", cal: 380, p: 6, c: 50, f: 18 },
  { en: "Potato Chips", ar: "شيبسي", cat: "Snack", cal: 530, p: 6, c: 50, f: 35 },
  { en: "Bake Rolz", ar: "بيك رولز", cat: "Snack", cal: 450, p: 10, c: 65, f: 15 },
  { en: "Corn Flakes", ar: "كورن فليكس", cat: "Carb", cal: 360, p: 8, c: 80, f: 1 },
  { en: "Oats", ar: "شوفان", cat: "Carb", cal: 390, p: 16, c: 66, f: 7 },
  { en: "Lentil Soup", ar: "شوربة عدس", cat: "Soup", cal: 150, p: 10, c: 20, f: 4 },
  { en: "Chicken Pane", ar: "فراخ بانيه", cat: "Protein", cal: 300, p: 25, c: 15, f: 15 },
  { en: "Grilled Chicken", ar: "فراخ مشوية", cat: "Protein", cal: 200, p: 30, c: 0, f: 8 },
  { en: "Beef Steak", ar: "لحم ستيك", cat: "Protein", cal: 250, p: 26, c: 0, f: 15 },
  { en: "Alexandrian Liver", ar: "كبدة اسكندراني", cat: "Dish", cal: 220, p: 25, c: 5, f: 10 },
  { en: "Alexandrian Sausage", ar: "سجق اسكندراني", cat: "Dish", cal: 320, p: 18, c: 5, f: 25 },
  { en: "Fried Tilapia", ar: "سمك بلطي مقلي", cat: "Protein", cal: 250, p: 20, c: 5, f: 15 },
  { en: "Grilled Bouri", ar: "سمك بوري مشوي", cat: "Protein", cal: 200, p: 22, c: 0, f: 12 },
  { en: "Tuna Canned", ar: "تونة معلبة", cat: "Protein", cal: 130, p: 25, c: 0, f: 3 },
  { en: "Beef Burger", ar: "برجر لحم", cat: "Protein", cal: 300, p: 18, c: 5, f: 22 },
  { en: "Chicken Burger", ar: "برجر دجاج", cat: "Protein", cal: 250, p: 20, c: 8, f: 15 },
  { en: "Hot Dog", ar: "هوت دوج", cat: "Protein", cal: 280, p: 12, c: 4, f: 24 },
  { en: "Luncheon Meat", ar: "لانشون", cat: "Protein", cal: 250, p: 14, c: 6, f: 18 },
  { en: "Pastrami", ar: "بسطرمة", cat: "Protein", cal: 200, p: 22, c: 2, f: 12 },
  { en: "Beef Bacon", ar: "بيف بيكون", cat: "Protein", cal: 400, p: 20, c: 2, f: 35 },
  { en: "Sausage", ar: "سوسيس", cat: "Protein", cal: 300, p: 12, c: 4, f: 25 },
  { en: "Minced Meat", ar: "لحم مفروم", cat: "Protein", cal: 250, p: 22, c: 0, f: 18 },
  { en: "Spaghetti", ar: "مكرونة اسباجيتي", cat: "Carb", cal: 350, p: 12, c: 75, f: 2 },
  { en: "Penne", ar: "مكرونة قلم", cat: "Carb", cal: 350, p: 12, c: 75, f: 2 },
  { en: "Rice", ar: "أرز", cat: "Carb", cal: 130, p: 3, c: 28, f: 0 },
  { en: "Basmati Rice", ar: "أرز بسمتي", cat: "Carb", cal: 120, p: 3, c: 25, f: 0 },
  { en: "Brown Rice", ar: "أرز بني", cat: "Carb", cal: 110, p: 3, c: 23, f: 1 },
  { en: "Vermicelli", ar: "شعرية", cat: "Carb", cal: 360, p: 10, c: 75, f: 1 },
  { en: "Lisan Asfour", ar: "لسان عصفور", cat: "Carb", cal: 360, p: 10, c: 75, f: 1 },
  { en: "Ghee", ar: "سمنة", cat: "Fat", cal: 900, p: 0, c: 0, f: 100 },
  { en: "Butter", ar: "زبدة", cat: "Fat", cal: 700, p: 1, c: 1, f: 80 },
  { en: "Corn Oil", ar: "زيت ذرة", cat: "Fat", cal: 880, p: 0, c: 0, f: 100 },
  { en: "Sunflower Oil", ar: "زيت عباد شمس", cat: "Fat", cal: 880, p: 0, c: 0, f: 100 },
  { en: "Olive Oil", ar: "زيت زيتون", cat: "Fat", cal: 880, p: 0, c: 0, f: 100 },
  { en: "Milk", ar: "حليب", cat: "Dairy", cal: 60, p: 3, c: 5, f: 3 },
  { en: "Yogurt", ar: "زبادي", cat: "Dairy", cal: 60, p: 4, c: 5, f: 3 },
  { en: "Greek Yogurt", ar: "زبادي يوناني", cat: "Dairy", cal: 80, p: 8, c: 4, f: 4 },
  { en: "Cream", ar: "قشطة", cat: "Dairy", cal: 350, p: 2, c: 3, f: 35 },
  { en: "Eggs", ar: "بيض", cat: "Protein", cal: 140, p: 12, c: 1, f: 10 },
  { en: "Tomato Paste", ar: "صلصة طماطم", cat: "Condiment", cal: 80, p: 4, c: 18, f: 1 },
  { en: "Ketchup", ar: "كاتشب", cat: "Condiment", cal: 100, p: 1, c: 25, f: 0 },
  { en: "Mayonnaise", ar: "مايونيز", cat: "Condiment", cal: 680, p: 1, c: 1, f: 75 },
  { en: "Mustard", ar: "مسطردة", cat: "Condiment", cal: 60, p: 4, c: 6, f: 3 },
  { en: "Vinegar", ar: "خل", cat: "Condiment", cal: 20, p: 0, c: 1, f: 0 },
  { en: "Soy Sauce", ar: "صويا صوص", cat: "Condiment", cal: 60, p: 8, c: 5, f: 0 },
  { en: "Hot Sauce", ar: "هوت صوص", cat: "Condiment", cal: 15, p: 1, c: 3, f: 0 },
  { en: "Moussaka", ar: "مسقعة", cat: "Dish", cal: 350, p: 10, c: 20, f: 25 },
  { en: "Roast Beef", ar: "روست بيف", cat: "Protein", cal: 220, p: 26, c: 0, f: 12 },
  { en: "Fattoush", ar: "فتوش", cat: "Dish", cal: 180, p: 4, c: 25, f: 8 },
  { en: "Tabouleh", ar: "تبولة", cat: "Dish", cal: 150, p: 4, c: 20, f: 8 },
  { en: "Baba Ghanoush", ar: "بابا غنوج", cat: "Condiment", cal: 120, p: 2, c: 10, f: 8 },
  { en: "Hummus", ar: "حمص", cat: "Condiment", cal: 160, p: 5, c: 15, f: 10 },
  { en: "Waraq Enab", ar: "ورق عنب", cat: "Dish", cal: 200, p: 3, c: 30, f: 8 },
  { en: "Kibbeh", ar: "كبيبة", cat: "Dish", cal: 320, p: 15, c: 25, f: 18 },
  { en: "Sambousek Meat", ar: "سمبوسك لحم", cat: "Dish", cal: 250, p: 10, c: 20, f: 15 },
  { en: "Sambousek Cheese", ar: "سمبوسك جبنة", cat: "Dish", cal: 270, p: 8, c: 20, f: 18 },
  { en: "Goulash Meat", ar: "جلاش باللحمة", cat: "Dish", cal: 400, p: 15, c: 35, f: 22 },
  { en: "Lentil Soup", ar: "شوربة عدس", cat: "Soup", cal: 180, p: 10, c: 25, f: 4 },
  { en: "Orzo Soup", ar: "شوربة لسان عصفور", cat: "Soup", cal: 150, p: 5, c: 25, f: 4 },
  { en: "Pigeon Stuffed", ar: "حمام محشي", cat: "Dish", cal: 500, p: 35, c: 40, f: 20 }
];

const modifiers = [
  { en: "Spicy", ar: "حار", mult: 1.0 },
  { en: "Low Fat", ar: "قليل الدسم", mult: 0.7 },
  { en: "Diet", ar: "دايت", mult: 0.8 },
  { en: "Extra Cheese", ar: "إكسترا جبنة", mult: 1.3 },
  { en: "Grilled", ar: "مشوي", mult: 0.9 },
  { en: "Fried", ar: "مقلي", mult: 1.4 },
  { en: "Jumbo", ar: "جامبو", mult: 1.5 },
  { en: "Mini", ar: "ميني", mult: 0.5 },
  { en: "Family Size", ar: "حجم عائلي", mult: 2.0 },
  { en: "Sugar-Free", ar: "خالي من السكر", mult: 0.85 },
  { en: "Whole Wheat", ar: "قمح كامل", mult: 0.95 },
  { en: "Organic", ar: "عضوي", mult: 1.0 },
  { en: "with Meat", ar: "باللحمة", mult: 1.2 },
  { en: "with Chicken", ar: "بالفراخ", mult: 1.15 },
  { en: "Alexandrian Style", ar: "على الطريقة الاسكندرانية", mult: 1.1 },
  { en: "with Nuts", ar: "بالمكسرات", mult: 1.25 },
  { en: "with Cream", ar: "بالقشطة", mult: 1.35 },
  { en: "Lite", ar: "لايت", mult: 0.75 },
  { en: "Zero Sugar", ar: "زيرو سكر", mult: 0.8 },
  { en: "Protein Plus", ar: "بروتين بلس", mult: 1.1 },
  { en: "Kids", ar: "أطفال", mult: 0.6 }
];

function readExistingItems() {
  const content = fs.readFileSync(inputFilePath, 'utf-8');
  const lines = content.split(/\r?\n/).filter(line => line.trim() !== '');
  return lines;
}

function generateNewItem(existingKeys) {
  let attempts = 0;
  while (attempts < 100) {
    const base = baseItems[rand(0, baseItems.length - 1)];
    const brand = brands[rand(0, brands.length - 1)];
    
    // 50% chance to have a modifier
    const hasModifier = Math.random() > 0.5;
    let modifier = null;
    if (hasModifier) {
      modifier = modifiers[rand(0, modifiers.length - 1)];
    }

    const name_en = modifier ? `${base.en} (${modifier.en})` : base.en;
    const name_ar = modifier ? `${base.ar} (${modifier.ar})` : base.ar;
    
    const key = `${name_en}-${brand}`;
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      
      const mult = modifier ? modifier.mult : 1.0;
      
      // Add some random noise (-10% to +10%)
      const noise = () => (Math.random() * 0.2 + 0.9);
      
      const cals = Math.round(base.cal * mult * noise());
      const p = (base.p * mult * noise()).toFixed(1);
      const c = (base.c * mult * noise()).toFixed(1);
      const f = (base.f * mult * noise()).toFixed(1);
      const fiber = (Math.random() * 5).toFixed(1);
      const sugar = (Math.random() * 10).toFixed(1);
      const score = rand(500, 900); // slightly less common than the top ones

      return `${name_en},${name_ar},${brand},${base.cat},${cals},${p},${c},${f},${fiber},${sugar},${score}`;
    }
    attempts++;
  }
  return null;
}

async function expandIngredients() {
  const lines = readExistingItems();
  const existingKeys = new Set();
  
  // Parse existing to avoid duplicates
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length >= 11) {
      existingKeys.add(`${parts[0]}-${parts[2]}`);
    }
  }

  let currentCount = lines.length - 1;
  const targetCount = 20000;
  let added = 0;

  console.log(`Current count: ${currentCount}. Target: ${targetCount}`);

  if (currentCount >= targetCount) {
    console.log("Database already has 10,000+ items.");
    return;
  }

  const newLines = [];
  while (currentCount + added < targetCount) {
    const newItem = generateNewItem(existingKeys);
    if (newItem) {
      newLines.push(newItem);
      added++;
    } else {
      // If we can't generate unique items anymore, just break
      console.log("Could not generate more unique items.");
      break;
    }
  }

  if (newLines.length > 0) {
    fs.appendFileSync(inputFilePath, '\n' + newLines.join('\n'), 'utf-8');
    console.log(`Successfully added ${added} new items to ingredients.txt`);
  }
}

expandIngredients();
