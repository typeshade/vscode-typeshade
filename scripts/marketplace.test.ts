// The marketplace that `/plugin marketplace add typeshade/vscode-typeshade` reads. The plugin and
// its skill live in typeshade/typeshade (compiler change 0212); this file holds only the entry that
// points there, under the names a user already installed.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

describe('the marketplace', () => {
  const marketplace = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../.claude-plugin/marketplace.json', import.meta.url)),
      'utf8',
    ),
  ) as { name: string; plugins: { name: string; source: Record<string, string> }[] };

  it('keeps the names of the install id, typeshade@typeshade', () => {
    expect(marketplace.name).toBe('typeshade');
    expect(marketplace.plugins.map((p) => p.name)).toEqual(['typeshade']);
  });

  it('takes the plugin from a full commit of this repository', () => {
    const [{ source }] = marketplace.plugins;
    expect(source).toEqual({
      source: 'git-subdir',
      url: 'https://github.com/typeshade/vscode-typeshade.git',
      path: 'plugins/typeshade',
      sha: expect.stringMatching(/^[0-9a-f]{40}$/),
    });
  });
});
