import type { LayoutPropValue, StoreLayout } from "../../lib/types";

export type SectionPattern = {
  id: string;
  group: string;
  name: string;
  description: string;
  type: string;
  props: Record<string, LayoutPropValue>;
};

export type PageBlueprint = {
  id: string;
  name: string;
  description: string;
  tone: string;
  theme: Pick<StoreLayout["theme"], "accent" | "mode" | "font" | "radius" | "density"> & Partial<Pick<StoreLayout["theme"], "contentWidth" | "sectionSpacing" | "textScale" | "contrast" | "reduceMotion">>;
  sections: { type: string; props?: Record<string, LayoutPropValue> }[];
};

const pattern = (
  id: string,
  group: string,
  name: string,
  description: string,
  type: string,
  props: Record<string, LayoutPropValue>,
): SectionPattern => ({ id, group, name, description, type, props });

/** Twenty-six ready-to-drop section compositions, built only from server-supported fields. */
export const SECTION_PATTERNS: SectionPattern[] = [
  pattern("hero-spotlight", "Hero", "Spotlight opener", "Big statement with a strong supporting line.", "hero", { eyebrow: "THE NEW DROP", title: "Make your mark.", subtitle: "A collection made to stand out.", align: "left", height: "tall", ctaLabel: "Explore the collection", ctaHref: "/products" }),
  pattern("hero-centred", "Hero", "Centre stage", "A centred, high-impact opening.", "hero", { eyebrow: "JUST LANDED", title: "The next chapter starts here.", subtitle: "Find your new favourite.", align: "center", height: "tall", ctaLabel: "Shop the drop", ctaHref: "/products" }),
  pattern("hero-editorial", "Hero", "Editorial cover", "A quieter, magazine-style introduction.", "hero", { eyebrow: "THE EDIT", title: "Objects with a point of view.", subtitle: "Thoughtful picks. Unmistakable character.", align: "left", height: "compact", ctaLabel: "Discover more", ctaHref: "/products" }),
  pattern("hero-minimal", "Hero", "Minimal statement", "Short copy and a compact opening.", "hero", { eyebrow: "WELCOME", title: "Less, but better.", subtitle: "The essentials, carefully chosen.", align: "left", height: "compact", ctaLabel: "View the range", ctaHref: "/products" }),
  pattern("hero-drop", "Hero", "Limited drop", "A launch-ready opener for a collection release.", "hero", { eyebrow: "LIMITED RELEASE", title: "THE DROP IS LIVE.", subtitle: "Your next favourite will not wait.", align: "center", height: "tall", ctaLabel: "Get the drop", ctaHref: "/products" }),
  pattern("hero-creator", "Hero", "Creator intro", "A personality-led introduction for a creator shop.", "hero", { eyebrow: "OFFICIAL STORE", title: "Bring the channel off-screen.", subtitle: "Made for the people who make the story.", align: "left", height: "tall", ctaLabel: "Shop creator merch", ctaHref: "/products" }),
  pattern("notice-launch", "Notice", "Launch announcement", "A bright message for a launch or release.", "announcement", { text: "THE NEW COLLECTION IS HERE — explore the latest drop.", tone: "accent", linkLabel: "Shop now", linkHref: "/products" }),
  pattern("notice-shipping", "Notice", "Shipping note", "A calmer service or delivery message.", "announcement", { text: "Free delivery on qualifying orders. See our shipping details.", tone: "muted", linkLabel: "Delivery info", linkHref: "/policies/shipping" }),
  pattern("featured-three", "Commerce", "Three-card feature", "Show three products with room around each card.", "featured", { title: "The short list", subtitle: "Three favourites worth a closer look.", count: 3, columns: "3" }),
  pattern("featured-four", "Commerce", "Four-card feature", "A balanced shelf for a larger product range.", "featured", { title: "Featured pieces", subtitle: "The best of the current collection.", count: 4, columns: "4" }),
  pattern("featured-two", "Commerce", "Two-card spotlight", "Give two hero products extra attention.", "featured", { title: "The headliners", subtitle: "Two standouts from the collection.", count: 2, columns: "2" }),
  pattern("catalogue-discover", "Commerce", "Discovery catalogue", "Search and sorting for a browse-first shop.", "catalogue", { title: "Explore everything", subtitle: "Find the piece that feels like yours.", showSearch: true, showSort: true, columns: "3" }),
  pattern("catalogue-clean", "Commerce", "Clean product grid", "A simple catalogue without extra controls.", "catalogue", { title: "The collection", subtitle: "", showSearch: false, showSort: false, columns: "4" }),
  pattern("categories-shop", "Commerce", "Category navigator", "Help customers jump straight to a category.", "categories", { title: "Find your lane", subtitle: "Browse the collection by category." }),
  pattern("categories-curated", "Commerce", "Curated categories", "A more editorial way to browse product groups.", "categories", { title: "Explore the edits", subtitle: "A few different worlds. One point of view." }),
  pattern("story-manifesto", "Story", "Brand manifesto", "A concise statement of what the brand stands for.", "richText", { title: "More than a product.", body: "We believe the details matter. Every choice should feel considered, every release should have a point of view, and every piece should earn its place.", align: "center" }),
  pattern("story-editorial", "Story", "Editorial story", "A longer introduction with a left-aligned reading flow.", "richText", { title: "The thinking behind it", body: "This collection brings together the ideas, references and details that shape the brand. Take a look around, find what speaks to you, and make it part of your own story.", align: "left" }),
  pattern("story-short", "Story", "Short brand note", "A compact brand introduction between product rows.", "richText", { title: "Made with intention", body: "Clear ideas. Strong design. No unnecessary extras.", align: "left" }),
  pattern("feature-craft", "Feature", "Craft and detail", "Copy-led feature with the image slot left optional.", "splitFeature", { title: "Details make the difference.", body: "Talk about the materials, process or thinking behind this collection. Keep the focus on what makes it worth choosing.", flip: false, ctaLabel: "Explore the range", ctaHref: "/products" }),
  pattern("feature-community", "Feature", "Community feature", "A second feature block with its visual on the right.", "splitFeature", { title: "Made to be part of your world.", body: "Speak to the people who wear, use or collect your products. Make the connection feel real and specific.", flip: true, ctaLabel: "Meet the collection", ctaHref: "/products" }),
  pattern("stats-proof", "Trust", "Trust markers", "A compact row of three genuine store details.", "stats", { title: "The details matter", items: [{ value: "30 days", label: "Returns window" }, { value: "24h", label: "Support response goal" }, { value: "Secure", label: "Checkout" }] }),
  pattern("faq-basics", "Trust", "Buying basics", "Answer common questions before checkout.", "faq", { title: "Good to know", items: [{ question: "How do I track my order?", answer: "Use the tracking link in your order confirmation when it is available." }, { question: "Can I return an item?", answer: "Please read the shop's returns policy for the current return window and conditions." }] }),
  pattern("faq-product", "Trust", "Product questions", "Answer product-specific questions in plain language.", "faq", { title: "Before you choose", items: [{ question: "Where can I find product details?", answer: "Open a product page to see its description and available information." }, { question: "Will more items be added?", answer: "New listings appear in the collection when they become available." }] }),
  pattern("quotes-community", "Social", "Community quote", "A single customer quote to add social proof.", "testimonials", { title: "From the community", items: [{ quote: "The design feels considered, and the whole experience was easy.", author: "A customer" }] }),
  pattern("newsletter-updates", "Social", "New-drop updates", "Invite people to hear about future releases.", "newsletter", { title: "Be first to hear.", body: "Get updates when new collections and releases arrive.", buttonLabel: "Keep me posted", placeholder: "Your email address" }),
  pattern("logos-mentions", "Social", "Press and mentions", "A strip for genuine press, partners or collaborators.", "logoStrip", { title: "In good company", items: [{ label: "Add a real publication" }, { label: "Add a real partner" }, { label: "Add a real feature" }] }),
  pattern("footer-close", "Closing", "Simple closing note", "Finish with a short brand note.", "footer", { note: "Thanks for being part of the story.", links: [{ label: "Shop all", href: "/products" }, { label: "Shipping", href: "/policies/shipping" }, { label: "Returns", href: "/policies/returns" }] }),
];

export const PAGE_BLUEPRINTS: PageBlueprint[] = [
  {
    id: "creator-merch",
    name: "Creator merch drop",
    description: "A bold launch page with an announcement, creator-led hero, featured shelf and full catalogue.",
    tone: "Creator / merch",
    theme: { accent: "#ff6a1a", mode: "dark", font: "sans", radius: "round", density: "comfortable" },
    sections: [
      { type: "announcement", props: { text: "OFFICIAL MERCH — THE LATEST DROP IS HERE.", tone: "accent", linkLabel: "Shop now", linkHref: "/products" } },
      { type: "hero", props: { eyebrow: "OFFICIAL CREATOR STORE", title: "WEAR THE STORY.", subtitle: "The channel's world, brought off-screen.", description: "Discover pieces inspired by the edits, characters and moments that make the channel.", align: "left", height: "tall", ctaLabel: "Explore the collection", ctaHref: "/products" } },
      { type: "featured", props: { title: "Featured drop", subtitle: "Start with the latest favourites.", count: 4, columns: "4" } },
      { type: "richText", props: { title: "From the screen to your everyday.", body: "A shop built around the style, energy and community behind the channel. Pick your favourite pieces and make the story your own.", align: "center" } },
      { type: "catalogue", props: { title: "Shop all merch", subtitle: "Explore the full collection.", showSearch: true, showSort: true, columns: "4" } },
      { type: "newsletter", props: { title: "Don't miss the next drop.", body: "Get updates when new pieces arrive.", buttonLabel: "Notify me", placeholder: "Your email address" } },
      { type: "footer", props: { note: "Thanks for supporting the channel.", links: [{ label: "YouTube", href: "https://www.youtube.com/" }, { label: "Shipping", href: "/policies/shipping" }, { label: "Returns", href: "/policies/returns" }] } },
    ],
  },
  {
    id: "noir-editorial",
    name: "Noir editorial",
    description: "A premium, restrained storefront with strong typography and a focused product grid.",
    tone: "Premium / editorial",
    theme: { accent: "#c9a36a", mode: "dark", font: "serif", radius: "sharp", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "THE COLLECTION", title: "A quieter kind of statement.", subtitle: "Considered pieces. Lasting character.", align: "left", height: "tall", ctaLabel: "Discover the edit", ctaHref: "/products" } },
      { type: "featured", props: { title: "Selected pieces", subtitle: "A small edit of the collection.", count: 3, columns: "3" } },
      { type: "richText", props: { title: "A point of view.", body: "A thoughtful collection shaped by clarity, quality and the details that are easy to overlook.", align: "center" } },
      { type: "catalogue", props: { title: "The full edit", subtitle: "", showSearch: true, showSort: true, columns: "3" } },
      { type: "footer", props: { note: "An independent shop with its own point of view.", links: [{ label: "Shipping", href: "/policies/shipping" }, { label: "Returns", href: "/policies/returns" }] } },
    ],
  },
  {
    id: "streetwear-drop",
    name: "Streetwear release",
    description: "A punchy page for limited releases, capsule collections and streetwear.",
    tone: "Streetwear / bold",
    theme: { accent: "#e6ff37", mode: "dark", font: "sans", radius: "sharp", density: "compact" },
    sections: [
      { type: "announcement", props: { text: "NEW RELEASE — EXPLORE THE LATEST CAPSULE.", tone: "accent", linkLabel: "View drop", linkHref: "/products" } },
      { type: "hero", props: { eyebrow: "CAPSULE 01", title: "MAKE SOME NOISE.", subtitle: "Built for people with their own lane.", align: "left", height: "tall", ctaLabel: "Shop the release", ctaHref: "/products" } },
      { type: "featured", props: { title: "The headliners", subtitle: "Start here.", count: 2, columns: "2" } },
      { type: "categories", props: { title: "Choose your lane", subtitle: "Find your next everyday piece." } },
      { type: "catalogue", props: { title: "Shop the full drop", showSearch: true, showSort: true, columns: "4" } },
      { type: "footer", props: { note: "Small runs. Strong ideas.", links: [{ label: "Shipping", href: "/policies/shipping" }, { label: "Returns", href: "/policies/returns" }] } },
    ],
  },
  {
    id: "minimal-store",
    name: "Minimal essentials",
    description: "A clean, fast route from the opening message to the product catalogue.",
    tone: "Minimal / clean",
    theme: { accent: "#222222", mode: "light", font: "sans", radius: "soft", density: "compact" },
    sections: [
      { type: "hero", props: { eyebrow: "WELCOME", title: "The essentials, made simple.", subtitle: "A focused collection for everyday use.", align: "left", height: "compact", ctaLabel: "Shop all", ctaHref: "/products" } },
      { type: "featured", props: { title: "Popular picks", subtitle: "", count: 4, columns: "4" } },
      { type: "catalogue", props: { title: "All products", showSearch: true, showSort: true, columns: "4" } },
      { type: "faq", props: { title: "Quick answers", items: [{ question: "How do returns work?", answer: "Read the returns policy for the current window and conditions." }] } },
      { type: "footer", props: { note: "Thanks for stopping by.", links: [{ label: "Shipping", href: "/policies/shipping" }, { label: "Returns", href: "/policies/returns" }] } },
    ],
  },
  {
    id: "brand-story",
    name: "Brand story first",
    description: "Lead with the idea behind the shop, then introduce the products.",
    tone: "Story / brand",
    theme: { accent: "#b77a54", mode: "light", font: "serif", radius: "soft", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "OUR POINT OF VIEW", title: "Every detail has a reason.", subtitle: "A collection shaped by a clear idea.", align: "center", height: "tall", ctaLabel: "See the collection", ctaHref: "/products" } },
      { type: "richText", props: { title: "Why we made this.", body: "Use this space to explain the inspiration, principles and people behind the shop. Make the story specific, honest and memorable.", align: "center" } },
      { type: "splitFeature", props: { title: "Built around the details.", body: "Describe what makes the collection different and what customers should notice first.", flip: false, ctaLabel: "Explore products", ctaHref: "/products" } },
      { type: "featured", props: { title: "A few favourites", count: 3, columns: "3" } },
      { type: "testimonials", props: { title: "Kind words", items: [{ quote: "A really thoughtful collection and a straightforward experience.", author: "A customer" }] } },
      { type: "footer", props: { note: "The story continues with you.", links: [{ label: "Shop all", href: "/products" }, { label: "Contact", href: "/policies/contact" }] } },
    ],
  },
  {
    id: "lookbook",
    name: "Lookbook layout",
    description: "An editorial flow with a visual-first split feature and curated products.",
    tone: "Lookbook / visual",
    theme: { accent: "#a7b5c9", mode: "dark", font: "serif", radius: "soft", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "THE LOOKBOOK", title: "A collection in motion.", subtitle: "Explore the ideas behind each piece.", align: "center", height: "tall", ctaLabel: "Browse the edit", ctaHref: "/products" } },
      { type: "splitFeature", props: { title: "The first look.", body: "Introduce the visual direction, inspiration or theme of this collection.", flip: false } },
      { type: "featured", props: { title: "Featured in the edit", count: 4, columns: "4" } },
      { type: "splitFeature", props: { title: "The details.", body: "Use a second feature to tell a deeper story about the range.", flip: true } },
      { type: "catalogue", props: { title: "Explore all pieces", showSearch: true, showSort: true, columns: "3" } },
    ],
  },
  {
    id: "product-launch",
    name: "Product launch",
    description: "Designed to introduce one release, promote it and answer buying questions.",
    tone: "Launch / conversion",
    theme: { accent: "#ff6438", mode: "light", font: "sans", radius: "round", density: "comfortable" },
    sections: [
      { type: "announcement", props: { text: "NOW AVAILABLE — DISCOVER THE NEW RELEASE.", tone: "accent", linkLabel: "Shop now", linkHref: "/products" } },
      { type: "hero", props: { eyebrow: "INTRODUCING", title: "Meet the new release.", subtitle: "The latest addition to the collection.", align: "left", height: "tall", ctaLabel: "Explore now", ctaHref: "/products" } },
      { type: "splitFeature", props: { title: "What makes it different?", body: "Highlight the real features and benefits customers should know.", flip: false } },
      { type: "featured", props: { title: "The new favourites", count: 3, columns: "3" } },
      { type: "faq", props: { title: "Before you order", items: [{ question: "Where can I see the details?", answer: "Open a product listing to view its description and available information." }] } },
      { type: "catalogue", props: { title: "Shop the collection", showSearch: true, showSort: true, columns: "4" } },
    ],
  },
  {
    id: "community",
    name: "Community hub",
    description: "A warm creator or community shop with testimonials and newsletter signup.",
    tone: "Community / creator",
    theme: { accent: "#8f7cff", mode: "dark", font: "sans", radius: "round", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "WELCOME IN", title: "Made for the community.", subtitle: "A place to find the pieces you connect with.", align: "center", height: "tall", ctaLabel: "Browse the shop", ctaHref: "/products" } },
      { type: "featured", props: { title: "Community favourites", count: 4, columns: "4" } },
      { type: "testimonials", props: { title: "From the community", items: [{ quote: "The whole collection feels like it belongs to the people around it.", author: "A customer" }] } },
      { type: "stats", props: { title: "The shop at a glance", items: [{ value: "30 days", label: "Returns window" }, { value: "Secure", label: "Checkout" }] } },
      { type: "newsletter", props: { title: "Stay in the loop.", body: "Hear about new arrivals and future releases.", buttonLabel: "Sign me up", placeholder: "Your email address" } },
      { type: "footer", props: { note: "Thanks for being here.", links: [{ label: "Shop all", href: "/products" }, { label: "Contact", href: "/policies/contact" }] } },
    ],
  },
  {
    id: "new-arrivals",
    name: "New arrivals",
    description: "A browse-first design that puts new products and search up front.",
    tone: "Catalogue / discovery",
    theme: { accent: "#2e8b79", mode: "light", font: "sans", radius: "soft", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "FRESH FINDS", title: "Just landed.", subtitle: "Explore the latest additions to the shop.", align: "left", height: "compact", ctaLabel: "See new arrivals", ctaHref: "/products" } },
      { type: "featured", props: { title: "New and notable", subtitle: "A few recent highlights.", count: 4, columns: "4" } },
      { type: "categories", props: { title: "Browse by category", subtitle: "Jump straight to what you are looking for." } },
      { type: "catalogue", props: { title: "Shop all products", showSearch: true, showSort: true, columns: "4" } },
      { type: "newsletter", props: { title: "New things, first.", body: "Get a note when the shop adds new products.", buttonLabel: "Notify me", placeholder: "Your email address" } },
    ],
  },
  {
    id: "gift-guide",
    name: "Gift guide",
    description: "A seasonal, gift-focused layout that helps customers explore the catalogue.",
    tone: "Seasonal / gifts",
    theme: { accent: "#bb5362", mode: "light", font: "serif", radius: "round", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "THE GIFT EDIT", title: "Find something memorable.", subtitle: "Thoughtful picks for the people who matter.", align: "center", height: "tall", ctaLabel: "Explore gifts", ctaHref: "/products" } },
      { type: "categories", props: { title: "Browse the gift edit", subtitle: "Start with a category that feels right." } },
      { type: "featured", props: { title: "Gift-worthy favourites", count: 4, columns: "4" } },
      { type: "richText", props: { title: "A little thought goes a long way.", body: "Use this section to explain gift options, packaging or the story behind the collection. Only include details the shop can genuinely provide.", align: "center" } },
      { type: "catalogue", props: { title: "All gift ideas", showSearch: true, showSort: true, columns: "3" } },
    ],
  },
  {
    id: "tech-store",
    name: "Modern tech",
    description: "A functional, product-led layout with clear category navigation and support answers.",
    tone: "Tech / functional",
    theme: { accent: "#42b7c7", mode: "dark", font: "mono", radius: "sharp", density: "compact" },
    sections: [
      { type: "hero", props: { eyebrow: "THE NEXT GENERATION", title: "Tools for the way ahead.", subtitle: "Explore practical picks and new ideas.", align: "left", height: "tall", ctaLabel: "Browse products", ctaHref: "/products" } },
      { type: "categories", props: { title: "Explore categories", subtitle: "Get to the right part of the catalogue." } },
      { type: "featured", props: { title: "Staff picks", subtitle: "Selected highlights.", count: 3, columns: "3" } },
      { type: "catalogue", props: { title: "All products", showSearch: true, showSort: true, columns: "4" } },
      { type: "faq", props: { title: "Need to know", items: [{ question: "Where do I find product specifications?", answer: "Open an individual product to see its available description and specifications." }] } },
    ],
  },
  {
    id: "artist-studio",
    name: "Artist studio",
    description: "A personal, creative storefront with story-led copy and a curated shelf.",
    tone: "Artist / portfolio",
    theme: { accent: "#d18bda", mode: "light", font: "serif", radius: "round", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "THE STUDIO SHOP", title: "A little piece of the process.", subtitle: "Explore work, ideas and objects from the studio.", align: "left", height: "tall", ctaLabel: "Explore the shop", ctaHref: "/products" } },
      { type: "richText", props: { title: "Made from ideas.", body: "Introduce the creative process, inspirations and details that make the work yours. Keep the story personal and honest.", align: "left" } },
      { type: "featured", props: { title: "Studio favourites", count: 3, columns: "3" } },
      { type: "gallery", props: { title: "Inside the studio", items: [] } },
      { type: "catalogue", props: { title: "Shop the work", showSearch: true, showSort: true, columns: "3" } },
    ],
  },
  {
    id: "bold-campaign",
    name: "Bold campaign",
    description: "A high-energy design for a promotion or short campaign.",
    tone: "Campaign / energetic",
    theme: { accent: "#ff4d37", mode: "dark", font: "sans", radius: "sharp", density: "compact" },
    sections: [
      { type: "announcement", props: { text: "CAMPAIGN LIVE — EXPLORE THE COLLECTION.", tone: "accent", linkLabel: "Shop now", linkHref: "/products" } },
      { type: "hero", props: { eyebrow: "THIS IS THE MOMENT", title: "GO ALL IN.", subtitle: "A limited-time edit with a clear point of view.", align: "center", height: "tall", ctaLabel: "Enter the collection", ctaHref: "/products" } },
      { type: "featured", props: { title: "The main event", count: 4, columns: "4" } },
      { type: "stats", props: { title: "Why shop here", items: [{ value: "Secure", label: "Checkout" }, { value: "30 days", label: "Returns window" }, { value: "Support", label: "Here when you need it" }] } },
      { type: "catalogue", props: { title: "Explore the full range", showSearch: true, showSort: true, columns: "4" } },
    ],
  },
  {
    id: "outdoor",
    name: "Outdoor supply",
    description: "An open, practical layout for outdoor, hobby and lifestyle products.",
    tone: "Lifestyle / outdoor",
    theme: { accent: "#567d57", mode: "light", font: "sans", radius: "soft", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "GET OUT THERE", title: "Made for your next chapter.", subtitle: "Explore useful pieces for life beyond the everyday.", align: "left", height: "tall", ctaLabel: "Explore the range", ctaHref: "/products" } },
      { type: "categories", props: { title: "Find your kit", subtitle: "Browse by activity or category." } },
      { type: "featured", props: { title: "Good places to start", count: 4, columns: "4" } },
      { type: "splitFeature", props: { title: "Ready for real use.", body: "Describe the practical details and intended use of your products accurately.", flip: true } },
      { type: "catalogue", props: { title: "Everything in the shop", showSearch: true, showSort: true, columns: "4" } },
    ],
  },
  {
    id: "wellness",
    name: "Calm and wellness",
    description: "A softer storefront with comfortable spacing and a reassuring tone.",
    tone: "Calm / wellness",
    theme: { accent: "#89a89a", mode: "light", font: "serif", radius: "round", density: "comfortable" },
    sections: [
      { type: "hero", props: { eyebrow: "A MOMENT FOR YOU", title: "Make room for the good stuff.", subtitle: "A considered collection for everyday rituals.", align: "center", height: "tall", ctaLabel: "Explore the collection", ctaHref: "/products" } },
      { type: "richText", props: { title: "A more thoughtful routine.", body: "Share the purpose of the shop and how the products fit into customers' everyday lives. Avoid promises that products cannot guarantee.", align: "center" } },
      { type: "featured", props: { title: "A few favourites", count: 3, columns: "3" } },
      { type: "faq", props: { title: "Helpful details", items: [{ question: "Where can I find product information?", answer: "Each product page contains its own description and available details." }] } },
      { type: "footer", props: { note: "Take your time. Find what feels right.", links: [{ label: "Shop all", href: "/products" }, { label: "Shipping", href: "/policies/shipping" }] } },
    ],
  },
];

export function buildBlueprintLayout(blueprint: PageBlueprint): StoreLayout {
  return {
    version: 1,
    theme: {
      accent: "",
      mode: "light",
      font: "sans",
      radius: "soft",
      density: "comfortable",
      contentWidth: "standard",
      sectionSpacing: "balanced",
      textScale: "normal",
      contrast: "standard",
      reduceMotion: false,
      ...blueprint.theme,
    },
    chrome: { headerLinks: [], footerLinks: [], footerNote: "", showStoreName: false, showCart: false, showChannelSwitcher: false },
    sections: blueprint.sections.map((entry, index) => ({
      id: `${entry.type.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${String(index + 1).padStart(2, "0")}`,
      type: entry.type,
      visible: true,
      props: { ...(entry.props ?? {}) },
    })),
  };
}
