import careConfig from "@careConfig";

import {
  HelpPage,
  helpAnswerSchema,
  helpSystemPrompt,
} from "@/components/HelpChat/helpPrompt";

export interface HelpOption {
  label: string;
  /** The number of a control on the screen the model was sent, or 0. */
  click: number;
  /** The number of a page in the list the model was sent, or 0. */
  page: number;
}

export interface HelpAnswer {
  intent: string;
  options: HelpOption[];
  sure: boolean;
  /** The first option is where the job is done, not a step towards it. */
  isDoneHere: boolean;
  reply: string;
}

export interface ModelMessage {
  role: "user" | "assistant";
  content: string;
}

const MAX_ANSWER_TOKENS = 512;

// A place as the model names it: c12 is a control on the screen, p30 a page.
function pointedAt(at: unknown) {
  const id = typeof at === "string" ? at : "";
  const number = Number(id.slice(1)) || 0;
  return {
    click: id.startsWith("c") ? number : 0,
    page: id.startsWith("p") ? number : 0,
  };
}

/**
 * Asks the model behind the help chat, with the pages this user can open.
 * `controlCount` is how many controls on the screen it was sent. Throws when
 * it gives no answer.
 */
export async function askHelp(
  messages: ModelMessage[],
  pages: HelpPage[],
  controlCount: number,
  signal: AbortSignal,
): Promise<HelpAnswer> {
  const response = await fetch(
    `${careConfig.helpChat.url}/v1/chat/completions`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        messages: [
          { role: "system", content: helpSystemPrompt(pages) },
          ...messages,
        ],
        temperature: 0,
        max_tokens: MAX_ANSWER_TOKENS,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "help_answer",
            schema: helpAnswerSchema(controlCount, pages.length),
          },
        },
      }),
    },
  );
  if (!response.ok) throw new Error(`Help chat: HTTP ${response.status}`);
  const data = await response.json();
  const answer: {
    intent?: string;
    options?: { label?: string; at?: unknown }[];
    sure?: boolean;
    done_here?: boolean;
    reply?: string;
  } = JSON.parse(data.choices[0].message.content);
  return {
    intent: answer.intent ?? "",
    options: Array.isArray(answer.options)
      ? answer.options.map(({ label, at }) => ({
          label: label ?? "",
          ...pointedAt(at),
        }))
      : [],
    sure: !!answer.sure,
    isDoneHere: !!answer.done_here,
    reply: answer.reply ?? "",
  };
}
