export interface NarrationRequest {
  scope: 'encounter' | 'weather' | 'npc';
  facts: Record<string, unknown>;
  fallbackPages: string[];
  choices: Array<{ id: string; label: string }>;
}

export interface NarrationResult {
  pages: string[];
  choices: Array<{ id: string; label: string }>;
  source: 'YAML_TEMPLATE' | 'LLM';
}

export interface INarratorService {
  narrate(req: NarrationRequest): Promise<NarrationResult>;
}

export class YamlTemplateNarrator implements INarratorService {
  async narrate(req: NarrationRequest): Promise<NarrationResult> {
    return {
      pages: req.fallbackPages.slice(0, 4).map((p) => p.slice(0, 140)),
      choices: req.choices.slice(0, 3).map((c) => ({ id: c.id, label: c.label.slice(0, 28) })),
      source: 'YAML_TEMPLATE',
    };
  }
}
