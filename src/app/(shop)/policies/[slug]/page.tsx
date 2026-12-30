import Link from "next/link";
import { notFound } from "next/navigation";
import { ALL_POLICIES, getPolicy, isLeadSection } from "@/lib/policies";

export function generateStaticParams() {
  return ALL_POLICIES.map((policy) => ({ slug: policy.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const policy = getPolicy(slug);
  return { title: policy ? policy.title : "Not found" };
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const policy = getPolicy(slug);
  if (!policy) notFound();

  const [lead, ...sections] = policy.sections;

  return (
    <div className="shell max-w-3xl py-16">
      <p className="eyebrow">Policy</p>
      <h1 className="mt-2 text-[clamp(2rem,4vw,3rem)] leading-none">{policy.title}</h1>
      {lead && isLeadSection(lead) ? (
        <p className="mt-4 text-[15px] leading-relaxed text-muted">{lead.body}</p>
      ) : null}
      <div className="mt-10 divide-y divide-line border-t border-line">
        {(lead && isLeadSection(lead) ? sections : policy.sections).map((section) => (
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
