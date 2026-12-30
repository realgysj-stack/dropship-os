import type { Database } from "better-sqlite3";
import { hashPassword, randomToken } from "./crypto";

const U = (id: string, w = 1200) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=80`;

type SeedProduct = {
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  tags: string[];
  price: number;
  compareAt?: number;
  cost: number;
  supplier: string;
  sku: string;
  inventory: number;
  rating: number;
  reviews: number;
  hero: string;
  gallery: string[];
  features: string[];
  variants?: { name: string; sku: string; delta?: number; swatch: string; inventory: number }[];
};

const SUPPLIERS = [
  { name: "Shenzhen Aurora Electronics", slug: "aurora", country: "CN", connector: "cj", lead: 7, reliability: 96, rating: 4.8 },
  { name: "Ningbo CraftWorks", slug: "craftworks", country: "CN", connector: "aliexpress", lead: 11, reliability: 91, rating: 4.6 },
  { name: "Zendrop US Fulfilment", slug: "zendrop-us", country: "US", connector: "zendrop", lead: 3, reliability: 98, rating: 4.9 },
  { name: "EU Wellness Collective", slug: "eu-wellness", country: "DE", connector: "spocket", lead: 5, reliability: 94, rating: 4.7 },
];

const PRODUCTS: SeedProduct[] = [
  {
    slug: "aurora-anc-headphones",
    title: "Aurora ANC Headphones",
    subtitle: "Studio-grade noise cancelling with 48-hour battery",
    description:
      "Aurora pairs a hybrid active noise-cancelling engine with 40mm bio-cellulose drivers, so flights, open offices and busy streets fade into the background. Memory-foam earcups keep pressure low across long sessions, and USB-C fast charge buys eight hours of playback in ten minutes.",
    category: "Audio",
    tags: ["bestseller", "noise-cancelling", "wireless"],
    price: 12900,
    compareAt: 17900,
    cost: 4120,
    supplier: "aurora",
    sku: "AUR-ANC-01",
    inventory: 148,
    rating: 4.8,
    reviews: 1284,
    hero: U("photo-1505740420928-5e560c06d30e"),
    gallery: [U("photo-1583394838336-acd977736f90"), U("photo-1484704849700-f032a568e944"), U("photo-1546435770-a3e426bf472b")],
    features: ["Hybrid ANC with transparency mode", "48h playback, 10min fast charge", "Multipoint Bluetooth 5.4", "Memory-foam earcups, 248g"],
    variants: [
      { name: "Midnight", sku: "AUR-ANC-01-BK", swatch: "#111318", inventory: 84 },
      { name: "Sandstone", sku: "AUR-ANC-01-SD", swatch: "#d8c3a5", inventory: 64 },
    ],
  },
  {
    slug: "pulse-mini-earbuds",
    title: "Pulse Mini Earbuds",
    subtitle: "Pocket-sized ANC buds with a 30-hour case",
    description:
      "At 3.9g per bud, Pulse Mini disappears into your ears while delivering punchy low end and clear calls through four beam-forming mics. The sliding case charges wirelessly and slips into a coin pocket.",
    category: "Audio",
    tags: ["new", "wireless"],
    price: 7900,
    compareAt: 9900,
    cost: 2380,
    supplier: "aurora",
    sku: "PLS-MINI-02",
    inventory: 212,
    rating: 4.6,
    reviews: 742,
    hero: U("photo-1606220945770-b5b6c2c55bf1"),
    gallery: [U("photo-1590658268037-6bf12165a8df"), U("photo-1572569511254-d8f925fe2cbb")],
    features: ["4-mic ENC call clarity", "30h with charging case", "IPX5 sweat resistant", "Wireless + USB-C charging"],
  },
  {
    slug: "meridian-smartwatch",
    title: "Meridian Smartwatch",
    subtitle: "Medical-grade sensors in a 9mm titanium case",
    description:
      "Meridian tracks HRV, blood oxygen and sleep stages with a five-LED array, then turns the data into a single daily readiness score. The AMOLED display stays readable at 2000 nits, and a 14-day battery means you charge it twice a month.",
    category: "Wearables",
    tags: ["bestseller", "health"],
    price: 18900,
    compareAt: 24900,
    cost: 6100,
    supplier: "aurora",
    sku: "MER-SW-03",
    inventory: 76,
    rating: 4.7,
    reviews: 2031,
    hero: U("photo-1523275335684-37898b6baf30"),
    gallery: [U("photo-1546868871-7041f2a55e12"), U("photo-1434493789847-2f02dc6ca35d")],
    features: ["14-day battery life", "HRV, SpO2 and sleep staging", "5ATM water resistance", "Sapphire crystal glass"],
    variants: [
      { name: "Graphite", sku: "MER-SW-03-GR", swatch: "#2b2f33", inventory: 40 },
      { name: "Silver", sku: "MER-SW-03-SV", swatch: "#cfd4d8", inventory: 36 },
    ],
  },
  {
    slug: "solstice-polarized-sunglasses",
    title: "Solstice Polarized Sunglasses",
    subtitle: "Featherweight acetate with Zeiss polarised lenses",
    description:
      "Hand-finished acetate frames meet Zeiss polarised lenses that cut glare without dulling colour. The 22g build and adjustable nose pads keep them comfortable from the first mile to the last.",
    category: "Wearables",
    tags: ["summer"],
    price: 8900,
    cost: 2140,
    supplier: "craftworks",
    sku: "SOL-SG-04",
    inventory: 134,
    rating: 4.5,
    reviews: 388,
    hero: U("photo-1511499767150-a48a237f0083"),
    gallery: [U("photo-1572635196237-14b3f281503f"), U("photo-1473496169904-658ba7c44d8a")],
    features: ["Zeiss polarised CR-39 lenses", "Italian acetate frame", "100% UVA/UVB block", "Includes hard case"],
  },
  {
    slug: "terra-ceramic-diffuser",
    title: "Terra Ceramic Diffuser",
    subtitle: "Stoneware ultrasonic diffuser with 12-hour run time",
    description:
      "A hand-glazed stoneware shell hides a whisper-quiet ultrasonic core. Terra mists for twelve hours on a single fill and shuts itself off when the reservoir runs dry.",
    category: "Home",
    tags: ["bestseller", "wellness"],
    price: 6400,
    compareAt: 7900,
    cost: 1780,
    supplier: "craftworks",
    sku: "TER-DI-05",
    inventory: 92,
    rating: 4.8,
    reviews: 954,
    hero: U("photo-1545156521-77bd85671d30"),
    gallery: [U("photo-1616486338812-3dadae4b4ace")],
    features: ["12-hour ultrasonic mist", "Hand-glazed stoneware", "Auto shut-off", "300ml reservoir"],
  },
  {
    slug: "lumen-desk-lamp",
    title: "Lumen Desk Lamp",
    subtitle: "Flicker-free task light with circadian dimming",
    description:
      "Lumen renders colour at CRI 97 and shifts from 5000K focus light to 2700K evening warmth on a schedule you set. The weighted aluminium base stays put and the arm folds flat for travel.",
    category: "Home",
    tags: ["workspace"],
    price: 9800,
    cost: 2960,
    supplier: "craftworks",
    sku: "LUM-DL-06",
    inventory: 58,
    rating: 4.6,
    reviews: 421,
    hero: U("photo-1507473885765-e6ed057f782c"),
    gallery: [U("photo-1513506003901-1e6a229e2d15"), U("photo-1543198126-a8ad8e47fb22")],
    features: ["CRI 97 flicker-free LEDs", "2700K-5000K tuning", "USB-C pass-through", "Anodised aluminium arm"],
  },
  {
    slug: "nomad-weekender-bag",
    title: "Nomad Weekender",
    subtitle: "Carry-on friendly waxed canvas duffel",
    description:
      "Waxed 18oz canvas, full-grain leather handles and a lay-flat shoe compartment make Nomad the bag you stop thinking about. It meets carry-on limits for every major airline.",
    category: "Travel",
    tags: ["bestseller", "leather"],
    price: 14900,
    compareAt: 18900,
    cost: 4600,
    supplier: "zendrop-us",
    sku: "NOM-WB-07",
    inventory: 41,
    rating: 4.9,
    reviews: 611,
    hero: U("photo-1553062407-98eeb64c6a62"),
    gallery: [U("photo-1547949003-9792a18a2601"), U("photo-1560343090-f0409e92791a")],
    features: ["40L carry-on capacity", "Waxed 18oz canvas", "Lay-flat shoe compartment", "Lifetime hardware warranty"],
    variants: [
      { name: "Olive", sku: "NOM-WB-07-OL", swatch: "#5c6150", inventory: 21 },
      { name: "Charcoal", sku: "NOM-WB-07-CH", swatch: "#3a3d40", inventory: 20 },
    ],
  },
  {
    slug: "voyage-packing-cubes",
    title: "Voyage Packing Cubes",
    subtitle: "Compression cubes that halve suitcase volume",
    description:
      "A four-piece compression set with YKK zips and ripstop nylon. Two-way compression zips squeeze a week of clothing into a carry-on, and the mesh lids keep everything visible.",
    category: "Travel",
    tags: ["travel"],
    price: 3900,
    cost: 890,
    supplier: "zendrop-us",
    sku: "VOY-PC-08",
    inventory: 320,
    rating: 4.7,
    reviews: 1877,
    hero: U("photo-1553531384-cc64ac80f931"),
    gallery: [U("photo-1581553680321-4fffae59fccd")],
    features: ["4-piece compression set", "YKK zips, ripstop nylon", "Mesh visibility lids", "Packs into itself"],
  },
  {
    slug: "flux-resistance-bands",
    title: "Flux Resistance Bands",
    subtitle: "Five-layer latex bands with 90kg combined tension",
    description:
      "Flux bands use layered natural latex that resists snapping and keeps tension linear through the full range. The set stacks to 90kg and ships with a door anchor and ankle straps.",
    category: "Fitness",
    tags: ["fitness"],
    price: 4400,
    compareAt: 5900,
    cost: 1120,
    supplier: "eu-wellness",
    sku: "FLX-RB-09",
    inventory: 187,
    rating: 4.6,
    reviews: 2304,
    hero: U("photo-1598289431512-b97b0917affc"),
    gallery: [U("photo-1517836357463-d25dfeac3438")],
    features: ["5 bands, up to 90kg", "Five-layer natural latex", "Door anchor + ankle straps", "Travel pouch included"],
  },
  {
    slug: "recover-massage-gun",
    title: "Recover Massage Gun",
    subtitle: "Brushless percussive therapy, 5 speeds, 45dB",
    description:
      "A brushless motor delivers 3200 percussions per minute at library-quiet volume. Six heads cover every muscle group and the aluminium body stays cool through a full session.",
    category: "Fitness",
    tags: ["recovery", "bestseller"],
    price: 11900,
    compareAt: 15900,
    cost: 3480,
    supplier: "eu-wellness",
    sku: "REC-MG-10",
    inventory: 63,
    rating: 4.7,
    reviews: 1096,
    hero: U("photo-1600334129128-685c5582fd35"),
    gallery: [U("photo-1571019613454-1cb2f99b2d8b")],
    features: ["3200 PPM brushless motor", "6 interchangeable heads", "6-hour battery", "Under 45dB"],
  },
  {
    slug: "botanica-vitamin-c-serum",
    title: "Botanica Vitamin C Serum",
    subtitle: "15% stabilised vitamin C with ferulic acid",
    description:
      "A brightening serum built on 15% ethylated ascorbic acid with ferulic acid and vitamin E. Fragrance-free, pH balanced and stable for twelve months after opening.",
    category: "Beauty",
    tags: ["skincare", "new"],
    price: 3800,
    cost: 940,
    supplier: "eu-wellness",
    sku: "BOT-VC-11",
    inventory: 240,
    rating: 4.5,
    reviews: 512,
    hero: U("photo-1556228720-195a672e8a03"),
    gallery: [U("photo-1620916566398-39f1143ab7be")],
    features: ["15% stabilised vitamin C", "Ferulic acid + vitamin E", "Fragrance-free formula", "30ml airless pump"],
  },
  {
    slug: "silk-sleep-mask",
    title: "Silk Sleep Mask",
    subtitle: "22-momme mulberry silk, total blackout",
    description:
      "Six layers of 22-momme mulberry silk block light without pressing on your eyes. The contoured bridge leaves room for lashes and the adjustable band never catches hair.",
    category: "Beauty",
    tags: ["sleep", "wellness"],
    price: 2900,
    cost: 720,
    supplier: "craftworks",
    sku: "SLK-SM-12",
    inventory: 410,
    rating: 4.8,
    reviews: 1402,
    hero: U("photo-1520006403909-838d6b92c22e"),
    gallery: [U("photo-1584100936595-c0654b55a2e2")],
    features: ["22-momme mulberry silk", "Contoured eye bridge", "Adjustable mulberry band", "Machine washable"],
  },
  {
    slug: "brew-precision-kettle",
    title: "Brew Precision Kettle",
    subtitle: "Gooseneck pour-over kettle with 1°C control",
    description:
      "A variable-temperature gooseneck kettle with a counterbalanced handle and 1°C precision. Hold mode keeps water at temperature for sixty minutes.",
    category: "Home",
    tags: ["coffee"],
    price: 10900,
    cost: 3240,
    supplier: "craftworks",
    sku: "BRW-PK-13",
    inventory: 47,
    rating: 4.7,
    reviews: 688,
    hero: U("photo-1495474472287-4d71bcdd2085"),
    gallery: [U("photo-1517668808822-9ebb02f2a0e6")],
    features: ["1°C temperature control", "60-minute hold mode", "0.9L stainless body", "Counterbalanced handle"],
  },
  {
    slug: "trail-hydration-bottle",
    title: "Trail Hydration Bottle",
    subtitle: "Vacuum-insulated 32oz bottle, 24h cold",
    description:
      "Double-wall 18/8 stainless steel keeps drinks cold for 24 hours and hot for 12. The leak-proof lid has a magnetic cap that stays out of your face mid-sip.",
    category: "Travel",
    tags: ["outdoor"],
    price: 3400,
    cost: 810,
    supplier: "zendrop-us",
    sku: "TRL-HB-14",
    inventory: 268,
    rating: 4.6,
    reviews: 3221,
    hero: U("photo-1602143407151-7111542de6e8"),
    gallery: [U("photo-1523362628745-0c100150b504")],
    features: ["24h cold / 12h hot", "18/8 stainless steel", "Leak-proof magnetic lid", "Fits standard cup holders"],
    variants: [
      { name: "Glacier", sku: "TRL-HB-14-GL", swatch: "#dfe7ea", inventory: 120 },
      { name: "Forest", sku: "TRL-HB-14-FR", swatch: "#31473a", inventory: 148 },
    ],
  },
];

const CUSTOMERS = [
  ["Amelia Hart", "amelia.hart@example.com", "US"],
  ["Noah Bennett", "noah.bennett@example.com", "GB"],
  ["Sofia Marchetti", "sofia.m@example.com", "IT"],
  ["Liam O'Connor", "liam.oconnor@example.com", "IE"],
  ["Yuki Tanaka", "yuki.tanaka@example.com", "JP"],
  ["Elena Novak", "elena.novak@example.com", "DE"],
  ["Marcus Reid", "marcus.reid@example.com", "US"],
  ["Priya Raman", "priya.raman@example.com", "IN"],
  ["Chloe Dubois", "chloe.dubois@example.com", "FR"],
  ["Ethan Walker", "ethan.walker@example.com", "CA"],
  ["Isabel Santos", "isabel.santos@example.com", "BR"],
  ["Oliver Grant", "oliver.grant@example.com", "AU"],
];

const CITIES: [string, string, string][] = [
  ["Austin", "TX", "78701"],
  ["Brooklyn", "NY", "11201"],
  ["London", "", "EC1A"],
  ["Berlin", "", "10115"],
  ["Toronto", "ON", "M5V"],
  ["Sydney", "NSW", "2000"],
  ["Paris", "", "75001"],
  ["Milan", "", "20121"],
];

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ts(daysAgo: number, hour: number, minute: number): string {
  const d = new Date(Date.now() - daysAgo * 86400000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString().replace("T", " ").slice(0, 19);
}

/** Populate a fresh database with a realistic demo store. No-op if data exists. */
function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60000).toISOString().replace("T", " ").slice(0, 19);
}

function seedInner(db: Database) {
  const existing = db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number };
  if (existing.n > 0) return;
  const suppliers = db.prepare("SELECT COUNT(*) AS n FROM suppliers").get() as { n: number };
  if (suppliers.n > 0) {
    // A half-seeded database: reseeding would collide on supplier slugs, so stop loudly instead of crashing every request.
    console.error("Database has suppliers but no products; run npm run db:reset to rebuild the demo store.", { suppliers: suppliers.n });
    return;
  }

  const adminEmail = process.env.ADMIN_EMAIL?.trim() || "admin@elbertostore.com";
  const envPassword = process.env.ADMIN_PASSWORD?.trim();
  const isProduction = process.env.NODE_ENV === "production";
  const adminPassword = envPassword || (isProduction ? randomToken(18) : "ChangeMe123!");
  if (isProduction && !envPassword) {
    // Never log the generated credential: process logs are readable by anyone with log access.
    // The owner account still exists and is unusable until an operator sets ADMIN_PASSWORD.
    console.warn(
      "ADMIN_PASSWORD was not set. Created the owner account with a generated password that is not logged;",
      "set ADMIN_PASSWORD before the first boot to sign in as",
      adminEmail,
    );
  }
  db.prepare("INSERT OR IGNORE INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'owner')").run(
    adminEmail,
    "Store Owner",
    hashPassword(adminPassword),
  );

  const insertSupplier = db.prepare(
    "INSERT INTO suppliers (name, slug, country, connector, lead_time_days, reliability, rating) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const supplierIds = new Map<string, number>();
  for (const s of SUPPLIERS) {
    const info = insertSupplier.run(s.name, s.slug, s.country, s.connector, s.lead, s.reliability, s.rating);
    supplierIds.set(s.slug, Number(info.lastInsertRowid));
  }

  const insertProduct = db.prepare(`INSERT INTO products
    (slug, title, subtitle, description, category, tags, price_cents, compare_at_cents, cost_cents,
     supplier_id, supplier_sku, inventory, status, rating, reviews_count, hero_image, images, features, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?)`);
  const insertVariant = db.prepare(
    "INSERT INTO variants (product_id, name, sku, price_delta_cents, inventory, swatch) VALUES (?, ?, ?, ?, ?, ?)",
  );

  type Row = { id: number; title: string; price: number; cost: number; supplierId: number; image: string; sku: string };
  const productRows: Row[] = [];

  PRODUCTS.forEach((p, i) => {
    const supplierId = supplierIds.get(p.supplier) ?? null;
    const created = ts(120 - i * 6, 9, 0);
    const info = insertProduct.run(
      p.slug,
      p.title,
      p.subtitle,
      p.description,
      p.category,
      JSON.stringify(p.tags),
      p.price,
      p.compareAt ?? null,
      p.cost,
      supplierId,
      p.sku,
      p.inventory,
      p.rating,
      p.reviews,
      p.hero,
      JSON.stringify([p.hero, ...p.gallery]),
      JSON.stringify(p.features),
      created,
      created,
    );
    const productId = Number(info.lastInsertRowid);
    for (const v of p.variants ?? []) {
      insertVariant.run(productId, v.name, v.sku, v.delta ?? 0, v.inventory, v.swatch);
    }
    productRows.push({
      id: productId,
      title: p.title,
      price: p.price,
      cost: p.cost,
      supplierId: supplierId ?? 0,
      image: p.hero,
      sku: p.sku,
    });
  });

  // Supplier catalogue feeds used by the one-click importer.
  const insertSp = db.prepare(`INSERT INTO supplier_products
    (supplier_id, external_id, title, category, image, cost_cents, msrp_cents, inventory, lead_days)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const feed: [string, string, string, string, string, number, number, number][] = [
    ["aurora", "AE-88121", "Halo Wireless Charging Pad", "Audio", U("photo-1591290619762-c588e7c1c2a4", 400), 1250, 3900, 640],
    ["aurora", "AE-88204", "Vertex Portable Speaker", "Audio", U("photo-1608043152269-423dbba4e7e1", 400), 2860, 7900, 310],
    ["craftworks", "NB-41002", "Kiln Ceramic Mug Set", "Home", U("photo-1514228742587-6b1558fcca3d", 400), 980, 3400, 480],
    ["craftworks", "NB-41130", "Linen Throw Blanket", "Home", U("photo-1580301762395-83a9a0b0e0e4", 400), 2140, 6900, 220],
    ["zendrop-us", "ZD-7719", "Apex Travel Neck Pillow", "Travel", U("photo-1521727857535-28d2047314ac", 400), 1120, 3900, 900],
    ["zendrop-us", "ZD-7802", "Summit Dry Bag 20L", "Travel", U("photo-1553062407-98eeb64c6a62", 400), 1740, 5400, 410],
    ["eu-wellness", "EW-2051", "Alpine Foam Roller", "Fitness", U("photo-1600881333168-2ef49b341f30", 400), 1490, 4400, 350],
    ["eu-wellness", "EW-2088", "Calm Magnesium Balm", "Beauty", U("photo-1608571423902-eed4a5ad8108", 400), 620, 2600, 520],
  ];
  for (const [slug, ext, title, cat, image, cost, msrp, inv] of feed) {
    insertSp.run(supplierIds.get(slug)!, ext, title, cat, image, cost, msrp, inv, 7);
  }

  // Customers
  const insertCustomer = db.prepare("INSERT INTO customers (email, name, country, created_at) VALUES (?, ?, ?, ?)");
  CUSTOMERS.forEach(([name, email, country], i) => insertCustomer.run(email, name, country, ts(200 - i * 9, 12, 0)));

  // Discount codes
  const insertDiscount = db.prepare(
    "INSERT INTO discounts (code, type, value, min_subtotal_cents, max_uses, uses, active, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  insertDiscount.run("WELCOME10", "percent", 10, 0, null, 214, 1, null);
  insertDiscount.run("FREESHIP", "shipping", 1, 5000, null, 96, 1, null);
  insertDiscount.run("SPRING25", "percent", 25, 12000, 500, 187, 1, ts(-45, 23, 59));
  insertDiscount.run("VIP15", "percent", 15, 20000, 100, 18, 0, null);

  // Orders across the last 90 days
  const rand = mulberry32(20261229);
  const insertOrder = db.prepare(`INSERT INTO orders
    (number, email, customer_name, status, payment_status, subtotal_cents, shipping_cents, discount_cents,
     tax_cents, total_cents, cost_cents, currency, shipping_address, tracking_number, carrier,
     discount_code, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', ?, ?, ?, ?, ?, ?, ?)`);
  const insertItem = db.prepare(`INSERT INTO order_items
    (order_id, product_id, supplier_id, title, variant, image, qty, unit_price_cents, cost_cents, fulfillment_status, supplier_order_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const statuses = [
    ["delivered", 0.52],
    ["shipped", 0.2],
    ["processing", 0.14],
    ["pending", 0.09],
    ["cancelled", 0.05],
  ] as const;
  const carriers = ["DHL Express", "UPS", "FedEx", "Royal Mail"];

  let orderNo = 10420;
  for (let i = 0; i < 78; i++) {
    const daysAgo = Math.floor(rand() * 90);
    const hour = 8 + Math.floor(rand() * 12);
    const minute = Math.floor(rand() * 60);
    const customer = CUSTOMERS[Math.floor(rand() * CUSTOMERS.length)];
    const [city, region, zip] = CITIES[Math.floor(rand() * CITIES.length)];

    let r = rand();
    let status: string = "delivered";
    for (const [s, p] of statuses) {
      if (r < p) {
        status = s;
        break;
      }
      r -= p;
    }
    if (daysAgo < 2 && status === "delivered") status = "processing";
    if (daysAgo < 5 && (status === "delivered" || status === "shipped")) status = "processing";

    const itemCount = 1 + Math.floor(rand() * 3);
    const chosen = new Set<number>();
    const items: { row: Row; qty: number }[] = [];
    for (let k = 0; k < itemCount; k++) {
      let idx = Math.floor(rand() * productRows.length);
      if (chosen.has(idx)) idx = (idx + 1) % productRows.length;
      chosen.add(idx);
      items.push({ row: productRows[idx], qty: 1 + Math.floor(rand() * 2) });
    }

    const subtotal = items.reduce((sum, it) => sum + it.row.price * it.qty, 0);
    let discount = 0;
    let code: string | null = null;
    if (rand() < 0.22) {
      if (subtotal >= 12000 && rand() < 0.5) {
        discount = Math.round(subtotal * 0.1);
        code = "WELCOME10";
      } else {
        discount = 0;
        code = "FREESHIP";
      }
    }
    // A free-shipping code waives shipping, exactly like the pricing engine does.
    const shipping = code === "FREESHIP" || subtotal - discount >= 7500 ? 0 : 695;
    const tax = Math.round((subtotal - discount) * 0.08);
    const total = subtotal - discount + shipping + tax;
    const cost = items.reduce((sum, it) => sum + it.row.cost * it.qty, 0);

    const created = ts(daysAgo, hour, minute);
    const tracking =
      status === "shipped" || status === "delivered" ? `1Z${Math.floor(rand() * 1e9).toString().padStart(9, "0")}` : null;
    const carrier = tracking ? carriers[Math.floor(rand() * carriers.length)] : null;

    const info = insertOrder.run(
      `NW-${orderNo++}`,
      customer[1],
      customer[0],
      status,
      status === "cancelled" ? "refunded" : "paid",
      subtotal,
      shipping,
      discount,
      tax,
      total,
      cost,
      JSON.stringify({ line1: `${10 + Math.floor(rand() * 900)} Market Street`, city, region, postal: zip, country: customer[2] }),
      tracking,
      carrier,
      code,
      "",
      created,
      created,
    );
    const orderId = Number(info.lastInsertRowid);
    for (const it of items) {
      const fulfilled = status === "delivered" ? "delivered" : status === "shipped" ? "shipped" : "unfulfilled";
      insertItem.run(
        orderId,
        it.row.id,
        it.row.supplierId,
        it.row.title,
        "",
        it.row.image,
        it.qty,
        it.row.price,
        it.row.cost,
        status === "cancelled" ? "cancelled" : fulfilled,
        status === "processing" || status === "shipped" || status === "delivered" ? `SO-${Math.floor(rand() * 900000 + 100000)}` : null,
      );
    }
  }

  // Activity feed
  const insertEvent = db.prepare("INSERT INTO events (type, message, meta, created_at) VALUES (?, ?, ?, ?)");
  insertEvent.run("supplier", "Zendrop US Fulfilment synced 412 inventory levels", "{}", minutesAgo(48));
  insertEvent.run("order", "3 orders auto-routed to Aurora Electronics", "{}", minutesAgo(25));
  // Only claim a reorder alert when a product is genuinely under the threshold.
  const reorder = db
    .prepare("SELECT title FROM products WHERE status = 'active' AND inventory < 25 ORDER BY inventory ASC LIMIT 1")
    .get() as { title: string } | undefined;
  if (reorder) {
    insertEvent.run("alert", `${reorder.title} below reorder point`, JSON.stringify({ severity: "warning" }), ts(1, 17, 5));
  }
  insertEvent.run("pricing", "Markup rule applied to 8 imported products", "{}", ts(2, 11, 30));
  insertEvent.run("supplier", "EU Wellness Collective API key verified", "{}", ts(3, 14, 2));

  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(
    "store",
    JSON.stringify({
      storeName: process.env.NEXT_PUBLIC_STORE_NAME || "Elberto Store",
      supportEmail: process.env.NEXT_PUBLIC_STORE_SUPPORT_EMAIL?.trim() || "support@elbertostore.com",
      currency: process.env.NEXT_PUBLIC_STORE_CURRENCY?.trim() || "USD",
      defaultMarkup: 2.6,
      freeShippingThreshold: 7500,
      lowStockThreshold: 25,
      autoFulfill: true,
      autoRouteSuppliers: true,
      taxRate: 8,
    }),
  );
}

/** Seed runs as one transaction so a failure can never leave a half-built store behind. */
export function seed(db: Database) {
  // IMMEDIATE takes the write lock up front: two instances booting a fresh file
  // would otherwise both read, then deadlock on the lock upgrade.
  db.transaction(() => seedInner(db)).immediate();
}
