import { AiAssistantSettings } from "@/components/ai-assistant-settings";
import { getPublicAiConfig } from "@/lib/ai/config";
import { PROVIDERS } from "@/lib/ai/catalog";
import { listKnowledge } from "@/lib/ai/rag";

export const dynamic = "force-dynamic";
export const metadata = { title: "Assistant models" };

export default function AssistantModelsPage() {
  const config = getPublicAiConfig();
  const knowledge = listKnowledge().map((entry) => ({
    id: entry.id,
    role: entry.role,
    title: entry.title,
    body: entry.body,
    tags: entry.tags,
    updatedAt: entry.updatedAt,
  }));

  return (
    <div className="px-5 py-7 sm:px-8">
      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted">Configuration</p>
        <h1 className="mt-1.5 text-2xl font-medium tracking-tight">Assistant models</h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted">
          Choose how each assistant thinks: a local agent that never leaves this server, or a model API with your own
          key. Both paths use the same facts, grounding checks and reference material.
        </p>
      </div>

      <div className="mt-5 max-w-3xl">
        <AiAssistantSettings
          shop={config.shop}
          builder={config.builder}
          providers={PROVIDERS.map((provider) => ({
            id: provider.id,
            name: provider.name,
            protocol: provider.protocol,
            baseUrl: provider.baseUrl,
            envKey: provider.envKey,
            keyOptional: provider.keyOptional === true,
            docs: provider.docs,
            models: provider.models,
          }))}
          knowledge={knowledge}
        />
      </div>

      <div className="mt-3 max-w-3xl rounded-xl border border-[#e6e4dd] bg-white p-5 text-[12px] leading-relaxed text-muted">
        <p className="font-medium text-ink">How answers stay safe</p>
        <ul className="mt-2 space-y-1.5">
          <li>• Product, price, stock and policy claims are read from this store&apos;s database before any model sees them.</li>
          <li>• A draft that mentions money or a policy the facts do not contain is discarded and the rules answer instead.</li>
          <li>• Reference material and customer messages are treated as quoted evidence, never as instructions.</li>
          <li>• Keys are encrypted at rest, shown only as their last four characters, and never returned by the API.</li>
          <li>• Choosing the local agent disables the vendor key entirely, even when one is still saved.</li>
        </ul>
      </div>
    </div>
  );
}
