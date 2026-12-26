import envConfig from '../../config/envConfig.js';
import { pool } from '../../db/dbConfig.js';

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export const isAiEnabled = () => Boolean(envConfig.nvidiaApiKey);

const extractJson = (text: string): any => {
  const trimmed = text.trim();
  // Strip optional markdown code fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch && fenceMatch[1] ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('AI response did not contain valid JSON');
  }
};

const callNvidiaChat = async (messages: ChatMessage[], maxTokens = 2000): Promise<string> => {
  if (!isAiEnabled()) {
    throw new Error('AI is not configured (missing NVIDIA_API_KEY)');
  }

  const body: Record<string, any> = {
    model: envConfig.nvidiaChatModel,
    messages,
    temperature: 0.2,
    max_tokens: maxTokens,
  };

  if (!envConfig.nvidiaEnableThinking) {
    body.chat_template_kwargs = { enable_thinking: false };
  }

  const res = await fetch(`${envConfig.nvidiaBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${envConfig.nvidiaApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`NVIDIA API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data: any = await res.json();
  const message = data?.choices?.[0]?.message;
  const content = message?.content || message?.reasoning_content || '';

  if (!content) {
    throw new Error('Empty response from NVIDIA API');
  }
  return content;
};

export const draftIssue = async (prompt: string) => {
  const systemPrompt = `You are a senior software engineering assistant inside Devtrace, an internal issue tracker.
Convert the user's rough note into a clean, structured issue.
Respond with ONLY valid JSON matching this exact schema (no markdown, no extra commentary):
{
  "title": "Concise issue title (max 80 chars)",
  "description": "Clear structured description with Context, Steps to Reproduce (or Goal for feature requests), and Expected Behavior",
  "type": "bug" | "feature_request"
}`;

  const raw = await callNvidiaChat([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: prompt },
  ]);

  const parsed = extractJson(raw);
  return {
    title: String(parsed.title || '').slice(0, 200),
    description: String(parsed.description || ''),
    type: parsed.type === 'feature_request' ? 'feature_request' : 'bug',
  };
};

export const triageIssue = async (title: string, description: string, excludeId?: number) => {
  const existingResult = await pool.query(
    `SELECT id, title, description, type, status FROM issues ORDER BY created_at DESC LIMIT 25`
  );
  const candidates = existingResult.rows.filter((row) => row.id !== excludeId);

  const systemPrompt = `You are an engineering triage assistant inside Devtrace.
Analyze the target issue and compare it against existing issues to detect likely duplicates.
Respond with ONLY valid JSON matching this exact schema (no markdown, no extra commentary):
{
  "suggestedType": "bug" | "feature_request",
  "priority": "low" | "medium" | "high" | "critical",
  "summary": "One crisp sentence summarizing impact and scope",
  "duplicates": [
    { "id": 123, "title": "Existing issue title", "reason": "Why it looks similar" }
  ]
}`;

  const existingSummary = candidates.length
    ? candidates.map((c) => `#${c.id} [${c.type}/${c.status}] ${c.title}: ${c.description.slice(0, 120)}`).join('\n')
    : '(No existing issues yet)';

  const raw = await callNvidiaChat([
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `TARGET ISSUE:\nTitle: ${title}\nDescription: ${description}\n\nEXISTING ISSUES:\n${existingSummary}`,
    },
  ]);

  const parsed = extractJson(raw);
  const allowedPriorities = ['low', 'medium', 'high', 'critical'];

  return {
    suggestedType: parsed.suggestedType === 'feature_request' ? 'feature_request' : 'bug',
    priority: allowedPriorities.includes(parsed.priority) ? parsed.priority : 'medium',
    summary: String(parsed.summary || ''),
    duplicates: Array.isArray(parsed.duplicates)
      ? parsed.duplicates
          .filter((d: any) => d && Number.isInteger(Number(d.id)) && candidates.some((c) => c.id === Number(d.id)))
          .slice(0, 5)
          .map((d: any) => ({
            id: Number(d.id),
            title: String(d.title || ''),
            reason: String(d.reason || ''),
          }))
      : [],
  };
};

export const suggestFix = async (issue: { id: number; title: string; description: string; type: string; status: string }) => {
  const systemPrompt = `You are a principal software engineer helping resolve an issue in Devtrace.
Provide a concise root-cause analysis (or implementation plan if feature_request) and actionable steps.
Respond with ONLY valid JSON matching this exact schema (no markdown, no extra commentary):
{
  "analysis": "2-3 sentence root-cause hypothesis or architecture note",
  "steps": ["Step 1", "Step 2", "Step 3"]
}`;

  const raw = await callNvidiaChat([
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `Issue #${issue.id} [${issue.type} / ${issue.status}]\nTitle: ${issue.title}\nDescription: ${issue.description}`,
    },
  ]);

  const parsed = extractJson(raw);
  return {
    analysis: String(parsed.analysis || ''),
    steps: Array.isArray(parsed.steps) ? parsed.steps.map(String).slice(0, 6) : [],
  };
};
