import Link from "next/link";
import { ArrowRight, Boxes, Gauge, PackageCheck, Sparkles, Waypoints } from "lucide-react";
import { getCategories, listProducts } from "@/lib/queries";
import { ProductCard } from "@/components/product-card";
import { Stars } from "@/components/stars";
import { money } from "@/lib/format";

export const dynamic = "force-dynamic";

const CATEGORY_IMAGES: Record<string, string> = {
  Audio: "https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=900&q=80",
  Home: "https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=900&q=80",
  Travel: "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=900&q=80",
  Fitness: "https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=900&q=80",
};

const VALUES = [
  "Vetted suppliers",
  "Real-time inventory",
  "3-8 day delivery",
  "30-day returns",
  "Carbon-neutral shipping",
  "Secure checkout",
];

export default function HomePage() {
  const products = listProducts({ sort: "featured", limit: 8 });
  const categories = getCategories().filter((c) => CATEGORY_IMAGES[c.name]).slice(0, 3);
  const hero = products[0];
  const featured = products.slice(0, 4);
  const trending = products.slice(4, 8);

  return (
    <>
      {/* Hero */}
      <section className="shell pt-11 lg:pt-16">
        <div className="grid items-center gap-10 lg:grid-cols-[1.05fr_1fr]">
          <div className="fade-up">
            <span className="pill border border-line-strong bg-white text-ink">
              <Sparkles className="size-3 text-ember" /> New season, new makers
            </span>
            <h1 className="mt-5 text-[clamp(2.6rem,6vw,4.6rem)] leading-[0.95]">
              Considered goods,
              <br />
              sourced <span className="italic text-ember">well</span>.
            </h1>
            <p className="mt-6 max-w-md text-[15px] leading-relaxed text-muted">
              Everyday objects worth keeping — headphones, carry goods and small-batch homeware from a network of vetted
              makers. Every order routes to the warehouse that can deliver it fastest.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/products" className="btn btn-dark">
                Shop the collection <ArrowRight className="size-4" />
              </Link>
              <Link href="/policies/sourcing" className="btn btn-outline">
                How we source
              </Link>
            </div>
            <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
              <div className="flex items-center gap-3">
                <div className="flex -space-x-2">
                  {["#d8c3a5", "#5c6150", "#2b2f33", "#cfd4d8"].map((c) => (
                    <span key={c} className="size-8 rounded-full border-2 border-paper" style={{ background: c }} />
                  ))}
                </div>
                <div className="text-[12px] leading-tight">
                  <div className="flex items-center gap-1">
                    <Stars rating={4.8} />
                    <span className="font-medium">4.8</span>
                  </div>
                  <p className="text-muted">from 14,200+ orders</p>
                </div>
              </div>
              <div className="h-8 w-px bg-line" />
              <p className="text-[12px] leading-tight">
                <span className="block text-[15px] font-medium">48h</span>
                <span className="text-muted">average dispatch</span>
              </p>
              <div className="h-8 w-px bg-line" />
              <p className="text-[12px] leading-tight">
                <span className="block text-[15px] font-medium">4 regions</span>
                <span className="text-muted">warehouse network</span>
              </p>
            </div>
          </div>

          {hero ? (
            <div className="relative fade-up">
              <Link href={`/products/${hero.slug}`} className="block overflow-hidden rounded-[28px] border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={hero.hero}
                  alt={hero.title}
                  className="aspect-[5/6] w-full object-cover transition-transform duration-700 hover:scale-[1.03]"
                />
              </Link>
              <div className="absolute bottom-5 left-5 right-5 flex items-center justify-between gap-4 rounded-2xl border border-white/40 bg-white/85 p-4 backdrop-blur-md sm:right-auto sm:w-[280px]">
                <div>
                  <p className="eyebrow text-[10px]">Editor's pick</p>
                  <p className="mt-1 text-sm font-medium leading-tight">{hero.title}</p>
                  <p className="text-[13px] text-muted tabular">{money(hero.price)}</p>
                </div>
                <Link href={`/products/${hero.slug}`} className="btn btn-dark btn-sm rounded-full">
                  View
                </Link>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Value marquee */}
      <section className="mt-16 overflow-hidden border-y border-line bg-white py-4">
        <div className="marquee-track text-[11px] font-medium uppercase tracking-[0.2em] text-muted">
          {[...VALUES, ...VALUES].map((v, i) => (
            <span key={i} className="flex items-center gap-3 whitespace-nowrap">
              <span className="size-1 rounded-full bg-ember" />
              {v}
            </span>
          ))}
        </div>
      </section>

      {/* Featured grid */}
      <section className="shell mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Best sellers</p>
            <h2 className="mt-2 text-[clamp(1.9rem,3.4vw,2.8rem)] leading-tight">The ones that keep selling out</h2>
          </div>
          <Link href="/products?sort=rating" className="link-underline text-sm font-medium">
            All products <ArrowRight className="ml-1 inline size-3.5" />
          </Link>
        </div>
        <div className="mt-9 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {featured.map((p, i) => (
            <ProductCard key={p.id} product={p} priority={i < 2} />
          ))}
        </div>
      </section>

      {/* Categories */}
      <section className="shell mt-24">
        <div className="grid gap-4 md:grid-cols-3">
          {categories.map((c, i) => (
            <Link
              key={c.name}
              href={`/products?category=${encodeURIComponent(c.name)}`}
              className={`group relative overflow-hidden rounded-3xl border border-line ${i === 0 ? "md:row-span-2" : ""}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={CATEGORY_IMAGES[c.name]}
                alt={c.name}
                className={`w-full object-cover transition-transform duration-700 group-hover:scale-105 ${i === 0 ? "aspect-[4/5] md:aspect-auto md:h-full" : "aspect-[16/10]"}`}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 flex items-end justify-between p-5 text-white">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-white/70">{c.count} products</p>
                  <p className="display mt-1 text-2xl">{c.name}</p>
                </div>
                <span className="grid size-9 place-items-center rounded-full bg-white/20 backdrop-blur transition group-hover:bg-white group-hover:text-ink">
                  <ArrowRight className="size-4" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Operations story */}
      <section className="mt-24 bg-ink py-20 text-paper">
        <div className="shell grid gap-12 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <p className="eyebrow text-white/50">Under the hood</p>
            <h2 className="mt-3 text-[clamp(1.9rem,3.4vw,2.9rem)] leading-tight">
              A storefront <span className="italic">and</span> the operations engine behind it.
            </h2>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-white/60">
              DropShip OS ships with the full operating stack: supplier catalogues, automated order routing, inventory
              sync and margin analytics. Explore the live admin to see every order flowing through.
            </p>
            <Link href="/admin" className="btn btn-ember mt-8">
              Open the operations console <ArrowRight className="size-4" />
            </Link>
            <p className="mt-4 text-[11px] text-white/40">
              Demo credentials are on the sign-in screen.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { icon: Waypoints, title: "Order routing", copy: "Each line item is routed to the supplier with the best lead time and reliability score." },
              { icon: Boxes, title: "Catalogue import", copy: "Pull supplier feeds and apply your markup rules in a single click." },
              { icon: Gauge, title: "Margin control", copy: "Live cost, sell price and contribution margin on every product." },
              { icon: PackageCheck, title: "Fulfilment tracking", copy: "Tracking numbers sync back and customers see status instantly." },
            ].map(({ icon: Icon, title, copy }) => (
              <div key={title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                <Icon className="size-5 text-ember" />
                <p className="mt-4 text-sm font-medium">{title}</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-white/50">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Trending */}
      <section className="shell mt-24">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Just landed</p>
            <h2 className="mt-2 text-[clamp(1.9rem,3.4vw,2.8rem)] leading-tight">New to the shelf</h2>
          </div>
          <Link href="/products?sort=newest" className="link-underline text-sm font-medium">
            See what's new <ArrowRight className="ml-1 inline size-3.5" />
          </Link>
        </div>
        <div className="mt-9 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {trending.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </section>

      {/* Testimonials */}
      <section className="shell mt-24">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { quote: "The headphones arrived in three days and the packaging felt like a much more expensive store.", name: "Amelia H.", tag: "Verified buyer" },
            { quote: "Ordered the weekender on Thursday, carried it onto a Friday flight. No notes.", name: "Noah B.", tag: "Verified buyer" },
            { quote: "Returns were painless when I sized the wrong colour. Refund landed in two days.", name: "Sofia M.", tag: "Verified buyer" },
          ].map((t) => (
            <figure key={t.name} className="card flex flex-col justify-between p-7">
              <div>
                <Stars rating={5} size={14} />
                <blockquote className="mt-4 text-[15px] leading-relaxed">“{t.quote}”</blockquote>
              </div>
              <figcaption className="mt-6 text-[12px] text-muted">
                <span className="font-medium text-ink">{t.name}</span> · {t.tag}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="shell mt-24">
        <div className="relative overflow-hidden rounded-[32px] border border-line bg-sand px-8 py-14 text-center sm:px-16">
          <p className="eyebrow">The shortlist</p>
          <h2 className="mx-auto mt-3 max-w-2xl text-[clamp(2rem,4vw,3.1rem)] leading-[1.05]">
            Fewer, better things — chosen for how they age.
          </h2>
          <p className="mx-auto mt-4 max-w-lg text-sm text-muted">
            Twelve products, four suppliers, one standard. Start with the best sellers and see why 14,000 people have
            bought from Northwind.
          </p>
          <Link href="/products" className="btn btn-dark mt-8">
            Browse everything <ArrowRight className="size-4" />
          </Link>
        </div>
      </section>
    </>
  );
}
