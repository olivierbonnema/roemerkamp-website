// A stand-in for the SDK of the model: the test decides what it answers and
// sees what it was asked. No request leaves the test.
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Call {
  model: string
  max_tokens: number
  prompt: string
  // The fixed part of the instruction (reading one document) or "".
  systeem: string
  // "pdf" or "afbeelding" when the document itself went along, else "".
  bijlage: string
  bijlageBytes: number
  cache: boolean
  opts: any
  // Who spoke in the messages that were sent, in order ("user", "assistant").
  rollen: string[]
}

const standaard = () => ({ content: [{ type: "text", text: "{}" }], stop_reason: "end_turn" })

export const sdk = {
  calls: [] as Call[],
  // What the model answers. An Error is thrown.
  antwoord: ((_model: string, _prompt: string, _call: Call) => standaard()) as (model: string, prompt: string, call: Call) => any,
  geenSleutel: false,
  reset() {
    this.calls = []
    this.geenSleutel = false
    this.antwoord = () => standaard()
  },
}

export const fout = (status: number, name = "APIError", message = `status ${status}`) => Object.assign(new Error(message), { status: status || undefined, name })
// What the supplier answers when the account has no credit left: a plain 400.
export const geenTegoed = () => fout(400, "BadRequestError", '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}')
// What the SDK throws, before anything is sent, when there is no key.
export const geenSleutel = () => fout(0, "AnthropicError", "Could not resolve authentication method. Expected either apiKey or authToken to be set.")
export const tekst = (text: string, stop_reason = "end_turn") => ({ content: [{ type: "text", text }], stop_reason })

export default class Anthropic {
  constructor() {
    if (sdk.geenSleutel) throw new Error("no key")
  }
  messages = {
    create: async (params: any, opts: any) => {
      const inhoud = params.messages?.[0]?.content
      const delen = Array.isArray(inhoud) ? inhoud : [{ type: "text", text: String(inhoud ?? "") }]
      const bij = delen.find((d: any) => d.type === "document" || d.type === "image")
      const call: Call = {
        model: params.model,
        max_tokens: params.max_tokens,
        prompt: delen.filter((d: any) => d.type === "text").map((d: any) => d.text).join("\n"),
        systeem: Array.isArray(params.system) ? params.system.map((x: any) => x.text).join("\n") : "",
        bijlage: bij ? (bij.type === "document" ? "pdf" : "afbeelding") : "",
        bijlageBytes: bij ? Buffer.from(bij.source.data, "base64").length : 0,
        cache: Array.isArray(params.system) && params.system.some((x: any) => x.cache_control?.type === "ephemeral"),
        opts,
        rollen: Array.isArray(params.messages) ? params.messages.map((m: any) => String(m.role)) : [],
      }
      sdk.calls.push(call)
      const r = sdk.antwoord(params.model, call.prompt, call)
      if (r instanceof Error) throw r
      return r
    },
  }
}

// The tests that use this stand-in are about reading with the model, so the
// switch (lib/ai-lezen.ts) is on for them. A test of the switch sets it itself.
process.env.AI_STUKKEN_LEZEN = "aan"
