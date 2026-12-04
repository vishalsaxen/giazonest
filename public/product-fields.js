// Extra product details asked for in each category. A sub-category entry
// ("Category|Sub-category") replaces its category's list.
// A field with `options` shows a dropdown; otherwise a text box. Every field is
// optional; `format` and `maxlength` shape a text box as it's typed (formats.js),
// and `pattern` checks a filled-in value on save, showing `error` if it fails.

const brand = { key: "brand", label: "Brand" };
const material = { key: "material", label: "Material" };
const colour = { key: "colour", label: "Colour" };
const size = { key: "size", label: "Size / dimensions", hint: "e.g. 30 x 20 cm" };
const quantity = { key: "quantity", label: "Quantity per item", hint: "e.g. 500 g, 1 L, pack of 6" };
const warranty = { key: "warranty", label: "Warranty", hint: "e.g. 1 year" };
const vegNonVeg = { key: "diet", label: "Veg / non-veg", options: ["Veg", "Non-veg", "Egg", "Vegan"] };
const shelfLife = { key: "shelfLife", label: "Best before / shelf life", hint: "e.g. 6 months" };
// Optional FSSAI licence or registration number for food items: 14 digits.
const fssai = { key: "fssai", label: "FSSAI number", hint: "Optional, 14 digits", format: "digits", maxlength: 14, pattern: /^\d{14}$/, error: "The FSSAI number has 14 digits. Check it or leave it empty." };
const ageGroup = { key: "ageGroup", label: "Age group / class", hint: "e.g. 5–8 years, Class 6–8" };
const mode = { key: "mode", label: "Mode", options: ["At our centre", "At student's home", "Online", "Online and offline"] };
const duration = { key: "duration", label: "Course duration", hint: "e.g. 3 months" };
const timings = { key: "timings", label: "Batch timings", hint: "e.g. Mon–Fri, 5–7 pm" };
const feeFor = { key: "feeFor", label: "Price is for", options: ["Per month", "Per class", "Full course", "Per term", "Per year"] };

const FIELDS = {
  "Fashion & Clothing": [{ key: "sizes", label: "Sizes available", hint: "e.g. S, M, L, XL" }, colour, { key: "material", label: "Fabric / material" }, { key: "for", label: "For", options: ["Men", "Women", "Kids", "Unisex"] }],
  "Home & Kitchen": [brand, material, size, colour],
  "Electrical & Electronics": [brand, { key: "model", label: "Model" }, { key: "power", label: "Power", hint: "e.g. 9 W" }, warranty],
  "Glass Products": [colour, size, { key: "pieces", label: "Pieces in a set" }, { key: "fragile", label: "Packed for delivery", options: ["Yes", "Pickup only"] }],
  "Beauty & Personal Care": [brand, quantity, { key: "suitedFor", label: "Suited for", hint: "e.g. dry skin, all hair types" }, shelfLife],
  "Grocery & Daily Needs": [brand, quantity, vegNonVeg, shelfLife, fssai],
  "Handicrafts & Handmade": [material, size, colour, { key: "madeIn", label: "Made in / craft", hint: "e.g. Jaipur blue pottery" }],
  "Toys, Kids & Baby": [brand, ageGroup, material, { key: "battery", label: "Batteries", options: ["Not needed", "Included", "Not included"] }],
  "Mobile & Computer": [brand, { key: "model", label: "Model" }, { key: "condition", label: "Condition", options: ["New", "Refurbished", "Used"] }, warranty],
  "Automotive": [brand, { key: "fits", label: "Fits vehicle", hint: "e.g. Honda Activa, all bikes" }, material, warranty],
  "Sports & Fitness": [brand, size, material, ageGroup],
  "Sports & Fitness|Gym Nearby": [timings, feeFor, { key: "facilities", label: "Facilities", hint: "e.g. AC, trainer, lockers" }, { key: "trial", label: "Free trial", options: ["Yes", "No"] }],
  "Stationery & Office": [brand, { key: "pack", label: "Pack size", hint: "e.g. pack of 10" }, colour],
  "Jewellery & Accessories": [material, colour, { key: "occasion", label: "Occasion", hint: "e.g. wedding, daily wear" }],
  "Jewellery & Accessories|Watches": [brand, { key: "for", label: "For", options: ["Men", "Women", "Kids", "Unisex"] }, { key: "strap", label: "Strap", hint: "e.g. leather, steel" }, warranty],
  "Gifts & Lifestyle": [{ key: "occasion", label: "Occasion", hint: "e.g. birthday, Diwali" }, material, size, { key: "personalised", label: "Can be personalised", options: ["Yes", "No"] }],
  "Food": [quantity, vegNonVeg, shelfLife, { key: "delivery", label: "Home delivery", options: ["Yes", "Pickup only"] }, fssai],
  "School & Education": [ageGroup, mode, duration, timings, feeFor],
  "School & Education|Educational Products": [ageGroup, { key: "publisher", label: "Brand / publisher" }, { key: "board", label: "Board", hint: "e.g. CBSE, ICSE" }, { key: "language", label: "Language" }],
  "Real Estate": [{ key: "dealType", label: "For", options: ["Sale", "Rent", "Lease"] }, { key: "area", label: "Area", hint: "e.g. 650 sq ft" }, { key: "locality", label: "Locality / address" }, { key: "furnishing", label: "Furnishing", options: ["Unfurnished", "Semi-furnished", "Furnished"] }],
  "Civil Engineering": [{ key: "experience", label: "Experience", hint: "e.g. 10 years" }, { key: "serviceArea", label: "Areas served", hint: "e.g. Pune, Mumbai" }, { key: "qualification", label: "Qualification / licence", hint: "e.g. B.E. Civil, licensed surveyor" }],
  "Paintings": [{ key: "medium", label: "Medium", hint: "e.g. oil, acrylic, watercolour" }, size, { key: "artist", label: "Artist" }, { key: "framed", label: "Framed", options: ["Framed", "Unframed", "Both available"] }],
  "Paintings|Painting Mediums": [brand, quantity, colour],
  "Doctors": [{ key: "qualification", label: "Qualification", hint: "e.g. MBBS, MD" }, { key: "experience", label: "Experience", hint: "e.g. 10 years" }, { key: "clinic", label: "Clinic / hospital and address" }, { key: "timings", label: "Consultation timings", hint: "e.g. Mon–Sat, 10 am–2 pm" }, { key: "consultMode", label: "Consultation", options: ["In clinic", "Online", "Home visit", "In clinic and online"] }],
  "Flowers": [{ key: "flowers", label: "Flowers used", hint: "e.g. red roses, lilies" }, { key: "stems", label: "Stems / size", hint: "e.g. 12 stems, 2 ft" }, { key: "occasion", label: "Occasion", hint: "e.g. birthday, wedding" }, { key: "delivery", label: "Home delivery", options: ["Same day", "Next day", "Pickup only"] }],
  "Flowers|Plants": [{ key: "plant", label: "Plant name" }, { key: "potSize", label: "Pot size", hint: "e.g. 6 inch" }, { key: "light", label: "Placement", options: ["Indoor", "Outdoor", "Indoor or outdoor"] }, { key: "delivery", label: "Home delivery", options: ["Same day", "Next day", "Pickup only"] }],
  "Flowers|Artificial Flowers": [material, colour, size],
  "Flowers|Wedding & Event Decor": [{ key: "eventType", label: "Event", hint: "e.g. wedding, haldi, birthday" }, { key: "includes", label: "What's included", hint: "e.g. stage, entrance, car decor" }, { key: "serviceArea", label: "Areas served", hint: "e.g. Pune, Mumbai" }],
  "Flowers|Gifting Combos (Flowers with Cake or Chocolates)": [{ key: "flowers", label: "Flowers used", hint: "e.g. 10 red roses" }, { key: "comboWith", label: "Combo with", options: ["Cake", "Chocolates", "Cake and chocolates"] }, { key: "cake", label: "Cake / chocolate details", hint: "e.g. 500 g chocolate truffle, eggless" }, { key: "delivery", label: "Home delivery", options: ["Same day", "Next day", "Pickup only"] }],
  "Furniture": [brand, material, size, colour, { key: "condition", label: "Condition", options: ["New", "Used"] }, { key: "assembly", label: "Assembly", options: ["Free assembly", "Paid assembly", "Self assembly", "No assembly needed"] }, warranty],
  "Furniture|Mattresses": [brand, { key: "mattressSize", label: "Size", options: ["Single", "Double", "Queen", "King", "Custom"] }, { key: "thickness", label: "Thickness", hint: "e.g. 6 inch" }, { key: "mattressType", label: "Type", hint: "e.g. memory foam, spring, coir" }, warranty],
  "Furniture|Modular Kitchen": [material, { key: "layout", label: "Layout", options: ["Straight", "L-shaped", "U-shaped", "Parallel", "Island"] }, { key: "finish", label: "Finish", hint: "e.g. laminate, acrylic" }, { key: "priceBasis", label: "Price is for", options: ["Per sq ft", "Full kitchen", "Starting price"] }, warranty],
  "Furniture|Made-to-Order Furniture": [material, { key: "makes", label: "What we make", hint: "e.g. beds, wardrobes, sofas" }, { key: "leadTime", label: "Time to deliver", hint: "e.g. 2–3 weeks" }, { key: "serviceArea", label: "Areas served", hint: "e.g. Pune, Mumbai" }],
  "Furniture|Used / Second-hand Furniture": [brand, material, size, { key: "age", label: "How old", hint: "e.g. 2 years" }, { key: "usedCondition", label: "Condition", options: ["Like new", "Good", "Fair"] }],
  "Holidays": [{ key: "destination", label: "Destination(s)", hint: "e.g. Goa, Kerala, Manali" }, { key: "tripDuration", label: "Duration", hint: "e.g. 4 nights / 5 days" }, { key: "includes", label: "What's included", hint: "e.g. hotel, breakfast, cab, sightseeing" }, { key: "travelMode", label: "Travel", options: ["Flight included", "Train included", "Bus / cab included", "Not included"] }, { key: "groupSize", label: "Group size", hint: "e.g. 2 people, up to 40" }, { key: "priceBasis", label: "Price is for", options: ["Per person", "Per couple", "Per family", "Per group"] }, { key: "startsFrom", label: "Starts from (city)", hint: "e.g. Pune" }],
  "Other": [brand, size]
};

export const fieldsFor = (cat, sub) => FIELDS[`${cat}|${sub}`] || FIELDS[cat] || [brand];

// Services (classes, gyms) count seats or spots instead of items; doctors count appointments; holidays count packages.
const SERVICE = (cat, sub) => (cat === "School & Education" && sub !== "Educational Products") || (cat === "Sports & Fitness" && sub === "Gym Nearby");
export const stockLabel = (cat, sub) => cat === "Doctors" ? "Appointments available" : cat === "Holidays" ? "Packages available" : SERVICE(cat, sub) ? "Seats available" : "Items in stock";
export const itemWord = (cat, sub) => cat === "Doctors" ? "appointment" : cat === "Holidays" ? "package" : SERVICE(cat, sub) ? "seat" : "item";

// Price after discount, and rupee formatting.
export const sellingPrice = (p) => Math.max(0, (Number(p.price) || 0) - (Number(p.discount) || 0));
export const rupees = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

// GiaZoNest reviews every new or edited product before shoppers see it. Once a
// seller's KYC is verified, changing only an approved product's photos (or its
// stock) keeps the approval.
// Products saved before reviews existed have no review field and count as approved.
export const reviewOf = (p) => p.review || "Approved";
