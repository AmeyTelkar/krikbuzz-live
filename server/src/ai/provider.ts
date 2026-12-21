import type { DbPool } from '../db.js';
import { logger } from '../logger.js';

export type LlmPurpose = 'commentary' | 'moderation' | 'ask' | 'summary';

export interface LlmCompletionOptions {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  purpose: LlmPurpose;
}

export interface LlmCompletionResult {
  content: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
}

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  dailyBudget: number;
  commentaryDailyBudget: number;
  reservedDailyBudget: number;
  timeoutMs: number;
}

/**
 * Tiny semaphore so the commentary backlog can NEVER starve moderation, Ask, or summaries.
 */
class LaneSemaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

/**
 * Single typed OpenAI-compatible HTTP adapter (Gemini OpenAI compat, Groq, etc.).
 * - Separate concurrency lanes and daily budget caps for:
 *   1. Commentary lane (background, batchable, newest-first, TTL-bounded)
 *   2. Reserved interactive lane (chat moderation, Ask intent, innings summaries)
 * - Enforces bounded request timeouts and never logs keys or sensitive user content.
 */
export class LlmProvider {
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;
  private readonly commentaryLane = new LaneSemaphore(1);
  private readonly reservedLane = new LaneSemaphore(3);

  constructor(
    private readonly pool: DbPool,
    private readonly cfg: LlmConfig,
  ) {}

  isConfigured(): boolean {
    return this.cfg.apiKey.trim().length > 0 && this.cfg.baseUrl.trim().length > 0;
  }

  getModel(): string {
    return this.cfg.model;
  }

  isCircuitOpen(): boolean {
    return Date.now() < this.circuitOpenUntil;
  }

  private async getTodayBudgetRow(): Promise<{
    calls: number;
    commentaryUsed: number;
    reservedUsed: number;
  }> {
    const res = await this.pool.query<{
      calls: number;
      commentary_budget_used: number;
      reserved_budget_used: number;
    }>(
      `SELECT calls, commentary_budget_used, reserved_budget_used
       FROM llm_usage_daily
       WHERE usage_date = CURRENT_DATE`,
    );
    const r = res.rows[0];
    return {
      calls: Number(r?.calls ?? 0),
      commentaryUsed: Number(r?.commentary_budget_used ?? 0),
      reservedUsed: Number(r?.reserved_budget_used ?? 0),
    };
  }

  async hasCommentaryBudgetHeadroom(): Promise<boolean> {
    if (!this.isConfigured() || this.cfg.dailyBudget <= 0 || this.cfg.commentaryDailyBudget <= 0) {
      return false;
    }
    const row = await this.getTodayBudgetRow();
    return row.commentaryUsed < this.cfg.commentaryDailyBudget && row.calls < this.cfg.dailyBudget;
  }

  async hasReservedBudgetHeadroom(): Promise<boolean> {
    if (!this.isConfigured() || this.cfg.dailyBudget <= 0 || this.cfg.reservedDailyBudget <= 0) {
      return false;
    }
    const row = await this.getTodayBudgetRow();
    return row.reservedUsed < this.cfg.reservedDailyBudget && row.calls < this.cfg.dailyBudget;
  }

  async getDailyStats(): Promise<{
    calls: number;
    budget: number;
    commentaryBudgetUsed: number;
    commentaryBudget: number;
    reservedBudgetUsed: number;
    reservedBudget: number;
    commentaryCalls: number;
    moderationCalls: number;
    askCalls: number;
    summaryCalls: number;
    failures: number;
    circuitOpen: boolean;
  }> {
    const res = await this.pool.query<{
      calls: number;
      commentary_budget_used: number;
      reserved_budget_used: number;
      commentary_calls: number;
      moderation_calls: number;
      ask_calls: number;
      summary_calls: number;
      failures: number;
    }>(
      `SELECT calls, commentary_budget_used, reserved_budget_used,
              commentary_calls, moderation_calls, ask_calls, summary_calls, failures
       FROM llm_usage_daily
       WHERE usage_date = CURRENT_DATE`,
    );
    const r = res.rows[0];
    return {
      calls: Number(r?.calls ?? 0),
      budget: this.cfg.dailyBudget,
      commentaryBudgetUsed: Number(r?.commentary_budget_used ?? 0),
      commentaryBudget: this.cfg.commentaryDailyBudget,
      reservedBudgetUsed: Number(r?.reserved_budget_used ?? 0),
      reservedBudget: this.cfg.reservedDailyBudget,
      commentaryCalls: Number(r?.commentary_calls ?? 0),
      moderationCalls: Number(r?.moderation_calls ?? 0),
      askCalls: Number(r?.ask_calls ?? 0),
      summaryCalls: Number(r?.summary_calls ?? 0),
      failures: Number(r?.failures ?? 0),
      circuitOpen: this.isCircuitOpen(),
    };
  }

  private async recordUsage(
    purpose: LlmPurpose,
    promptTokens: number,
    completionTokens: number,
    failed: boolean,
  ): Promise<void> {
    const col =
      purpose === 'commentary'
        ? 'commentary_calls'
        : purpose === 'moderation'
          ? 'moderation_calls'
          : purpose === 'ask'
            ? 'ask_calls'
            : 'summary_calls';
    const laneCol = purpose === 'commentary' ? 'commentary_budget_used' : 'reserved_budget_used';
    try {
      await this.pool.query(
        `INSERT INTO llm_usage_daily
           (usage_date, calls, ${col}, ${laneCol}, prompt_tokens, completion_tokens, failures)
         VALUES (CURRENT_DATE, 1, 1, 1, $1, $2, $3)
         ON CONFLICT (usage_date) DO UPDATE SET
           calls = llm_usage_daily.calls + 1,
           ${col} = llm_usage_daily.${col} + 1,
           ${laneCol} = llm_usage_daily.${laneCol} + 1,
           prompt_tokens = llm_usage_daily.prompt_tokens + EXCLUDED.prompt_tokens,
           completion_tokens = llm_usage_daily.completion_tokens + EXCLUDED.completion_tokens,
           failures = llm_usage_daily.failures + EXCLUDED.failures,
           updated_at = NOW()`,
        [promptTokens, completionTokens, failed ? 1 : 0],
      );
    } catch (err) {
      logger.warn({ err }, 'Failed to record LLM usage metric');
    }
  }

  async complete(opts: LlmCompletionOptions): Promise<LlmCompletionResult> {
    if (!this.isConfigured()) {
      throw new Error('LLM_NOT_CONFIGURED');
    }
    if (this.isCircuitOpen()) {
      throw new Error('LLM_CIRCUIT_OPEN');
    }

    const lane = opts.purpose === 'commentary' ? this.commentaryLane : this.reservedLane;
    return lane.run(async () => {
      const endpoint = `${this.cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);

      try {
        const isReasoningModel = /gpt-oss|o1|o3/i.test(this.cfg.model);
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.cfg.apiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: this.cfg.model,
            temperature: opts.temperature ?? 0.2,
            max_tokens: opts.maxTokens ?? 350,
            ...(isReasoningModel ? { reasoning_effort: 'low' } : {}),
            ...(opts.jsonMode ? { response_format: { type: 'json_object' } } : {}),
            messages: [
              { role: 'system', content: opts.system },
              { role: 'user', content: opts.user },
            ],
          }),
        });

        if (!res.ok) {
          let detail = '';
          try {
            const errJson = (await res.json()) as {
              error?: { code?: string; message?: string };
            };
            const code = errJson.error?.code ?? '';
            const msg = (errJson.error?.message ?? '').replace(/Bearer\s+\S+/gi, '[REDACTED]').slice(0, 140);
            detail = [code, msg].filter(Boolean).join(' - ');
          } catch {
            // ignore non-JSON error body
          }

          if (res.status === 429) {
            const retrySec = Number(res.headers.get('retry-after')) || 30;
            this.circuitOpenUntil = Date.now() + Math.min(300, Math.max(5, retrySec)) * 1000;
          } else {
            this.consecutiveFailures += 1;
            if (this.consecutiveFailures >= 5) {
              this.circuitOpenUntil = Date.now() + 30_000;
            }
          }
          await this.recordUsage(opts.purpose, 0, 0, true);
          throw new Error(detail ? `LLM_HTTP_${res.status}: ${detail}` : `LLM_HTTP_${res.status}`);
        }

        const data = (await res.json()) as {
          model?: string;
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        const content = data.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || content.trim().length === 0) {
          await this.recordUsage(opts.purpose, 0, 0, true);
          throw new Error('LLM_EMPTY_RESPONSE');
        }

        this.consecutiveFailures = 0;
        const promptTokens = Number(data.usage?.prompt_tokens ?? 0);
        const completionTokens = Number(data.usage?.completion_tokens ?? 0);
        await this.recordUsage(opts.purpose, promptTokens, completionTokens, false);

        return {
          content: content.trim(),
          model: data.model ?? this.cfg.model,
          promptTokens,
          completionTokens,
        };
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          this.consecutiveFailures += 1;
          if (this.consecutiveFailures >= 5) {
            this.circuitOpenUntil = Date.now() + 30_000;
          }
          await this.recordUsage(opts.purpose, 0, 0, true);
          throw new Error('LLM_TIMEOUT', { cause: err });
        }
        throw err;
      } finally {
        clearTimeout(timer);
      }
    });
  }
}
