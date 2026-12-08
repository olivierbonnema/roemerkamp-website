// A stand-in for the SDK of the model: the test decides what it answers and
// sees what it was asked. No request leaves the test.
/* eslint-disable @typescript-eslint/no-explicit-any */
export const sdk = {
  calls: [] as { model: string; max_tokens: number; prompt: string; opts: any }[],
  // What the model answers, per model name. An Error is thrown.
  antwoord: ((_model: string, _prompt: string) => ({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" })) as (model: string, prompt: string) => any,
  geenSleutel: false,
  reset() {
    this.calls = []
    this.geenSleutel = false
    this.antwoord = () => ({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" })
  },
}

export const fout = (status: number, name = "APIError") => Object.assign(new Error(`status ${status}`), { status, name })
export const tekst = (text: string, stop_reason = "end_turn") => ({ content: [{ type: "text", text }], stop_reason })

export default class Anthropic {
  constructor() {
    if (sdk.geenSleutel) throw new Error("no key")
  }
  messages = {
    create: async (params: any, opts: any) => {
      const prompt = String(params.messages?.[0]?.content ?? "")
      sdk.calls.push({ model: params.model, max_tokens: params.max_tokens, prompt, opts })
      const r = sdk.antwoord(params.model, prompt)
      if (r instanceof Error) throw r
      return r
    },
  }
}
