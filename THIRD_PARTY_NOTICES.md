# Third-party notices

HeatmapSEO includes portions adapted from the projects below. Each keeps its own copyright and license, reproduced here as its license requires.

## OpenSEO

- Source: https://github.com/every-app/open-seo
- License: MIT
- Used in:
  - `tools/gbp-audit/providers/dataforseo.ts`: DataForSEO Business Data request shapes and task handling, adapted from `src/server/lib/dataforseo/business.ts`.
  - `tools/ai-visibility/providers/dataforseo.ts`: DataForSEO AI Optimization request and response handling (keyword escaping, the task_post / task_get flow and its in-progress status codes, reading LLM Responses sections, choosing a model from the live catalog).
  - `lib/server/mcp/tool.ts`: the MCP cost protocol (a free estimate tool, and a paid tool that takes the caller's cost ceiling), after `src/server/mcp/tools/`.
  - `skills/heatmapseo/SKILL.md`: the skill's structure, after `plugins/openseo/skills/local-seo/SKILL.md`.

```
MIT License

Copyright (c) 2026 Ben Senescu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Inter Tight

- Source: https://github.com/rsms/inter-tight
- License: SIL Open Font License 1.1
- Used in: `public/fonts/heatmap/`, the type of the heatmap image (`lib/server/heatmap-png.ts`). The license is next to the fonts, in `public/fonts/heatmap/OFL.txt`.
