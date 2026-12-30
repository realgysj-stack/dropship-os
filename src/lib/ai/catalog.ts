/**
 * The model catalogue the admin picks from.
 *
 * Every provider here is either OpenAI-compatible or has a small adapter in `client.ts`, so adding
 * a vendor is a data change, not a new integration. Model identifiers move fast; an admin can also
 * type a custom model id, which is why `models` is a curated shortlist rather than a hard limit.
 */

export type Protocol = "openai" | "anthropic" | "google";

export type ModelOption = {
  id: string;
  label: string;
  /** Rough guidance for the admin, not a runtime constraint. */
  note: string;
};

export type ProviderDefinition = {
  id: string;
  name: string;
  protocol: Protocol;
  baseUrl: string;
  /** Environment variable honoured when no key is saved in the admin panel. */
  envKey: string | null;
  /** Providers that run beside the app and may need no key at all. */
  keyOptional?: boolean;
  docs: string;
  models: ModelOption[];
};

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: "openai",
    name: "OpenAI",
    protocol: "openai",
    baseUrl: "https://api.openai.com/v1",
    envKey: "OPENAI_API_KEY",
    docs: "https://platform.openai.com/api-keys",
    models: [
      { id: "gpt-4o-mini", label: "GPT-4o mini", note: "Cheapest general choice for shop chat." },
      { id: "gpt-4o", label: "GPT-4o", note: "Stronger reasoning, higher cost." },
      { id: "gpt-4.1", label: "GPT-4.1", note: "Long context, good instruction following." },
      { id: "gpt-4.1-mini", label: "GPT-4.1 mini", note: "Balanced everyday model." },
      { id: "o4-mini", label: "o4-mini", note: "Reasoning model, slower and pricier." },
    ],
  },
  {
    id: "anthropic",
    name: "Anthropic",
    protocol: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    envKey: "ANTHROPIC_API_KEY",
    docs: "https://console.anthropic.com/settings/keys",
    models: [
      { id: "claude-sonnet-4-20250514", label: "Claude Sonnet 4", note: "Strong writing and policy adherence." },
      { id: "claude-3-7-sonnet-20250219", label: "Claude 3.7 Sonnet", note: "Previous generation Sonnet." },
      { id: "claude-3-5-haiku-20241022", label: "Claude 3.5 Haiku", note: "Fast and cheap for short replies." },
    ],
  },
  {
    id: "google",
    name: "Google Gemini",
    protocol: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    envKey: "GEMINI_API_KEY",
    docs: "https://aistudio.google.com/app/apikey",
    models: [
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", note: "Low latency, good for chat." },
      { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro", note: "Deeper reasoning, slower." },
      { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash", note: "Older fast model." },
    ],
  },
  {
    id: "groq",
    name: "Groq",
    protocol: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    envKey: "GROQ_API_KEY",
    docs: "https://console.groq.com/keys",
    models: [
      { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B", note: "Very fast hosted Llama." },
      { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B", note: "Cheapest, short replies." },
    ],
  },
  {
    id: "mistral",
    name: "Mistral",
    protocol: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    envKey: "MISTRAL_API_KEY",
    docs: "https://console.mistral.ai/api-keys",
    models: [
      { id: "mistral-large-latest", label: "Mistral Large", note: "Best Mistral quality." },
      { id: "mistral-small-latest", label: "Mistral Small", note: "Balanced cost." },
      { id: "open-mistral-nemo", label: "Mistral Nemo", note: "Small and cheap." },
    ],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    protocol: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    envKey: "DEEPSEEK_API_KEY",
    docs: "https://platform.deepseek.com/api_keys",
    models: [
      { id: "deepseek-chat", label: "DeepSeek Chat", note: "General chat, low cost." },
      { id: "deepseek-reasoner", label: "DeepSeek Reasoner", note: "Reasoning, slower." },
    ],
  },
  {
    id: "xai",
    name: "xAI",
    protocol: "openai",
    baseUrl: "https://api.x.ai/v1",
    envKey: "XAI_API_KEY",
    docs: "https://console.x.ai",
    models: [
      { id: "grok-3", label: "Grok 3", note: "General purpose." },
      { id: "grok-3-mini", label: "Grok 3 mini", note: "Cheaper, faster." },
    ],
  },
  {
    id: "together",
    name: "Together AI",
    protocol: "openai",
    baseUrl: "https://api.together.xyz/v1",
    envKey: "TOGETHER_API_KEY",
    docs: "https://api.together.ai/settings/api-keys",
    models: [
      {
        id: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
        label: "Llama 3.3 70B Turbo",
        note: "Open-weight model, hosted.",
      },
      {
        id: "Qwen/Qwen2.5-72B-Instruct-Turbo",
        label: "Qwen 2.5 72B Turbo",
        note: "Strong multilingual open model.",
      },
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    protocol: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    envKey: "OPENROUTER_API_KEY",
    docs: "https://openrouter.ai/keys",
    models: [
      { id: "openai/gpt-4o-mini", label: "GPT-4o mini (via OpenRouter)", note: "One key for many vendors." },
      {
        id: "anthropic/claude-3.5-sonnet",
        label: "Claude 3.5 Sonnet (via OpenRouter)",
        note: "Anthropic model through OpenRouter.",
      },
      {
        id: "meta-llama/llama-3.3-70b-instruct",
        label: "Llama 3.3 70B (via OpenRouter)",
        note: "Open model through OpenRouter.",
      },
    ],
  },
  {
    id: "ollama",
    name: "Ollama (local)",
    protocol: "openai",
    baseUrl: "http://localhost:11434/v1",
    envKey: null,
    keyOptional: true,
    docs: "https://ollama.com",
    models: [
      { id: "llama3.2", label: "Llama 3.2 (local)", note: "Runs on your own machine." },
      { id: "qwen2.5", label: "Qwen 2.5 (local)", note: "Good small local model." },
      { id: "mistral", label: "Mistral (local)", note: "Classic local option." },
    ],
  },
  {
    id: "lmstudio",
    name: "LM Studio (local)",
    protocol: "openai",
    baseUrl: "http://localhost:1234/v1",
    envKey: null,
    keyOptional: true,
    docs: "https://lmstudio.ai",
    models: [
      { id: "local-model", label: "Loaded LM Studio model", note: "Whatever model the server has loaded." },
    ],
  },
  {
    id: "custom",
    name: "Custom OpenAI-compatible",
    protocol: "openai",
    baseUrl: "",
    envKey: null,
    docs: "Any endpoint that implements /chat/completions.",
    models: [{ id: "", label: "Custom model id", note: "Type the model name your endpoint expects." }],
  },
];

export const PROVIDER_IDS = PROVIDERS.map((provider) => provider.id);

export function getProvider(id: string): ProviderDefinition | null {
  return PROVIDERS.find((provider) => provider.id === id) ?? null;
}

/** Every model across every provider, for the searchable picker. */
export function allModelOptions(): { provider: string; providerName: string; id: string; label: string; note: string }[] {
  return PROVIDERS.flatMap((provider) =>
    provider.models.map((model) => ({
      provider: provider.id,
      providerName: provider.name,
      id: model.id,
      label: model.label,
      note: model.note,
    })),
  );
}
