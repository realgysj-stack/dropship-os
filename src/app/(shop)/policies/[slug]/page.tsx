import Link from "next/link";
import { notFound } from "next/navigation";

const CONTENT: Record<string, { title: string; intro: string; sections: { heading: string; body: string }[] }> = {
  shipping: {
    title: "Shipping",
    intro: "Every order is routed to the warehouse that can reach you fastest, then shipped with a tracked carrier.",
    sections: [
      { heading: "Delivery windows", body: "US orders typically arrive in 3-5 business days. UK and EU orders in 4-8 business days. Rest of world 6-12 business days. Handing time is under 24 hours on business days." },
      { heading: "Costs", body: "Free standard shipping on orders over $75. Below that a flat $6.95 applies. Express options are quoted at checkout where the supplier supports them." },
      { heading: "Tracking", body: "A tracking number is emailed as soon as the supplier dispatches. You can also track any order from the Track order page using your order number and email." },
      { heading: "Customs", body: "Duties and import taxes for non-domestic shipments are the responsibility of the recipient unless collected at checkout." },
    ],
  },
  returns: {
    title: "Returns & refunds",
    intro: "If something isn't right, we'll fix it. Thirty days, no interrogation.",
    sections: [
      { heading: "The window", body: "Return any unused item in its original packaging within 30 days of delivery for a full refund or exchange." },
      { heading: "How to start", body: "Email support with your order number and a photo if the item arrived damaged. We issue a prepaid label within one business day." },
      { heading: "Refund timing", body: "Refunds are issued to the original payment method within 3-5 business days of the returned item being scanned by the carrier." },
      { heading: "Exceptions", body: "Personal care items that have been opened, and final-sale items, can't be returned for hygiene reasons." },
    ],
  },
  sourcing: {
    title: "How we source",
    intro: "A small catalogue is a deliberate choice. Everything here has been ordered, used and re-ordered.",
    sections: [
      { heading: "Supplier vetting", body: "We only work with suppliers with a reliability score above 90, verified business registration and a track record of dispatch within 24 hours." },
      { heading: "Sample testing", body: "Each product is ordered to our office and used for at least two weeks before it goes live. Anything that feels disposable doesn't make the cut." },
      { heading: "Ongoing checks", body: "Reliability, lead time and defect rate are reviewed monthly. Suppliers below threshold are paused and their products re-routed." },
      { heading: "Pricing honesty", body: "We price on a fixed markup over landed cost, not on what the market will bear. Compare-at prices reflect genuine prior pricing." },
    ],
  },
  contact: {
    title: "Contact",
    intro: "Real people, usually within a few hours.",
    sections: [
      { heading: "Support", body: "Email support@northwindsupply.com or use the chat widget on any product page. Hours are 8am-8pm UTC, seven days." },
      { heading: "Order changes", body: "Need to change an address? Reply to your confirmation email within 60 minutes and we'll intercept the supplier order." },
      { heading: "Wholesale", body: "For volumes above 50 units email wholesale@northwindsupply.com with your company details." },
      { heading: "Press", body: "Product samples and imagery: press@northwindsupply.com." },
    ],
  },
  privacy: {
    title: "Privacy",
    intro: "We collect the minimum needed to ship an order and improve the store.",
    sections: [
      { heading: "What we collect", body: "Name, email, shipping address, order history and basic analytics. Payment details are handled by our payment processor and never stored on our servers." },
      { heading: "How we use it", body: "To fulfil orders, provide support, prevent fraud and send order updates. Marketing email is opt-in only." },
      { heading: "Sharing", body: "We share the shipping details required with the supplier fulfilling your order and with the carrier. We never sell personal data." },
      { heading: "Your rights", body: "Request a copy or deletion of your data any time by emailing privacy@northwindsupply.com. We respond within 30 days." },
    ],
  },
  terms: {
    title: "Terms",
    intro: "The short version: we sell goods, you pay for them, both sides act in good faith.",
    sections: [
      { heading: "Orders", body: "An order is an offer to buy. We accept it when we send the confirmation email. If an item is mispriced or unavailable we may cancel and refund in full." },
      { heading: "Pricing", body: "All prices are in USD and include applicable sales tax where required. Shipping is calculated at checkout." },
      { heading: "Liability", body: "Our liability is limited to the value of the order. Nothing here limits rights you have under consumer law." },
      { heading: "Governing law", body: "These terms are governed by the laws of the jurisdiction in which the store operator is registered." },
    ],
  },
};

export function generateStaticParams() {
  return Object.keys(CONTENT).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = CONTENT[slug];
  return { title: page ? page.title : "Not found" };
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = CONTENT[slug];
  if (!page) notFound();

  return (
    <div className="shell max-w-3xl py-16">
      <p className="eyebrow">Policy</p>
      <h1 className="mt-2 text-[clamp(2rem,4vw,3rem)] leading-none">{page.title}</h1>
      <p className="mt-4 text-[15px] leading-relaxed text-muted">{page.intro}</p>
      <div className="mt-10 divide-y divide-line border-t border-line">
        {page.sections.map((section) => (
          <section key={section.heading} className="grid gap-4 py-7 sm:grid-cols-[200px_1fr]">
            <h2 className="text-base font-medium">{section.heading}</h2>
            <p className="text-[14px] leading-relaxed text-ink-soft">{section.body}</p>
          </section>
        ))}
      </div>
      <div className="mt-10 rounded-2xl bg-paper-2 p-5 text-[13px] text-muted">
        Questions about this policy?{" "}
        <Link href="/policies/contact" className="font-medium text-ink underline underline-offset-4">
          Get in touch
        </Link>
        .
      </div>
    </div>
  );
}
