/**
 * Compliance flagging for regulated gambling / lottery content and
 * download / invitation-code calls to action.
 *
 * Matching articles are placed in a review queue rather than silently published.
 * This module only classifies and reports; it never deletes or rewrites articles.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, sha256 } from '../../../scripts/layout-core.mjs';
import { PipelineError, makeDiagnostic } from '../../core/errors/index.mjs';

export const COMPLIANCE_RULES_PATH = 'config/compliance-rules.json';
export const REVIEW_QUEUE_PATH = 'data/review-queue.json';

export class ComplianceError extends PipelineError {
  constructor(code, message, options = {}) {
    super(code, message, options);
  }
}

export async function loadComplianceRules(rulesPath = join(ROOT, COMPLIANCE_RULES_PATH)) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(rulesPath, 'utf8'));
  } catch (err) {
    throw new ComplianceError('COMPLIANCE_RULES_READ_FAILED', `Cannot load compliance rules: ${err.message}`, {
      details: { path: rulesPath },
    });
  }
  return validateComplianceRules(parsed);
}

export function validateComplianceRules(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    throw new ComplianceError('INVALID_COMPLIANCE_RULES', 'Compliance rules must be a JSON object');
  }
  if (rules.schemaVersion !== 1) {
    throw new ComplianceError('UNSUPPORTED_COMPLIANCE_SCHEMA', 'Compliance rules require schemaVersion 1', {
      details: { schemaVersion: rules.schemaVersion },
    });
  }
  if (!Array.isArray(rules.rules) || rules.rules.length === 0) {
    throw new ComplianceError('INVALID_COMPLIANCE_RULES', 'Compliance rules require a non-empty rules array');
  }
  const ids = new Set();
  for (const rule of rules.rules) {
    if (!rule || typeof rule.id !== 'string' || !rule.id || ids.has(rule.id)) {
      throw new ComplianceError('INVALID_COMPLIANCE_RULES', 'Each compliance rule needs a unique string id');
    }
    if (!Array.isArray(rule.patterns) || rule.patterns.length === 0 || rule.patterns.some((p) => typeof p !== 'string' || !p)) {
      throw new ComplianceError('INVALID_COMPLIANCE_RULES', `Rule ${rule.id} requires non-empty string patterns`);
    }
    ids.add(rule.id);
  }
  return {
    defaultAction: 'hold_for_review',
    snippetMaxLength: 140,
    maxMatchesPerRule: 25,
    ...rules,
  };
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findLineSnippet(lines, lineNumber, match, maxLength) {
  const text = lines[lineNumber - 1] ?? '';
  const start = Math.max(0, match.index - 24);
  const end = Math.min(text.length, match.index + match[0].length + 48);
  let snippet = text.slice(start, end).trim();
  if (snippet.length > maxLength) snippet = `${snippet.slice(0, maxLength - 1)}…`;
  return snippet;
}

/** Flag lines in an article body that match configured high-risk rules. */
export function scanForFlags(body, { source = 'memory', rules } = {}) {
  if (typeof body !== 'string') {
    throw new ComplianceError('INVALID_INPUT', 'scanForFlags expects a Markdown string', { details: { source } });
  }
  const activeRules = rules ? validateComplianceRules(rules) : null;
  const ruleSet = activeRules?.rules ?? loadComplianceRulesSyncFallback();
  const snippetMaxLength = activeRules?.snippetMaxLength ?? 140;
  const maxMatchesPerRule = activeRules?.maxMatchesPerRule ?? 25;
  const lines = body.split(/\r?\n/);
  const matches = [];
  const categories = new Set();
  const severities = new Set();

  for (const rule of ruleSet) {
    const pattern = new RegExp(rule.patterns.map(escapeRegExp).join('|'), 'gi');
    let count = 0;
    for (const [lineIndex, line] of lines.entries()) {
      if (count >= maxMatchesPerRule) break;
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(line)) !== null) {
        if (count >= maxMatchesPerRule) break;
        matches.push({
          ruleId: rule.id,
          category: rule.category ?? rule.id,
          severity: rule.severity ?? 'high',
          term: match[0],
          line: lineIndex + 1,
          snippet: findLineSnippet(lines, lineIndex + 1, match, snippetMaxLength),
        });
        categories.add(rule.category ?? rule.id);
        severities.add(rule.severity ?? 'high');
        count += 1;
        if (match[0].length === 0) pattern.lastIndex += 1;
      }
    }
  }

  const severityRank = { info: 0, warning: 1, high: 2, critical: 3 };
  const severity = [...severities].sort((a, b) => (severityRank[b] ?? 0) - (severityRank[a] ?? 0))[0] ?? 'none';
  return {
    flagged: matches.length > 0,
    action: matches.length > 0 ? 'hold_for_review' : 'publish_allowed',
    source,
    severity,
    categories: [...categories].sort(),
    matchCount: matches.length,
    matches,
  };
}

// Used only when a caller does not supply rules in a synchronous context.
function loadComplianceRulesSyncFallback() {
  return [
    { id: 'regulated_gambling', category: 'regulated_gambling', severity: 'high', patterns: ['快3', '彩票', '购彩', '投注', '下注', '赔率', '倍投', '打码', '上分', '提分', '返点', '注单', '私彩', '彩神', '大发', '幸运购彩', '娱乐中心'] },
    { id: 'download_cta', category: 'download_cta', severity: 'high', patterns: ['app下载', '下载安装', '客户端下载', '老版app', '官网入口', '安卓下载', 'ios下载', '立即下载', '点击进入', '直接访问'] },
    { id: 'invitation_code_cta', category: 'invitation_code_cta', severity: 'high', patterns: ['邀请码', '直属邀请', '最高邀请码', '导师计划', '带单', '加群', '群聊', '代理', '首存', '充值', '注册即可', '新人福利'] },
    { id: 'high_risk_claims', category: 'high_risk_claims', severity: 'critical', patterns: ['必中', '稳赚', '包赔', '回血', '上岸', '必死', '稳台', '稳赚不赔', '轻松上岸', '内部计划'] },
  ];
}

/**
 * Evaluate a collection of articles and build a deterministic review queue.
 * Any flagged article receives status `pending_review` and must be explicitly
 * approved before publication.
 */
export function buildReviewQueue(articles, { rules, generatedOn = null, schemaVersion = 1 } = {}) {
  if (!Array.isArray(articles)) {
    throw new ComplianceError('INVALID_INPUT', 'buildReviewQueue expects an array of articles');
  }
  const activeRules = rules ? validateComplianceRules(rules) : null;
  const items = [];
  const diagnostics = [];
  for (const article of articles) {
    if (!article || typeof article !== 'object' || typeof article.path !== 'string' || typeof article.body !== 'string') {
      throw new ComplianceError('INVALID_ARTICLE', 'Each article requires string path and body');
    }
    const result = scanForFlags(article.body, { source: article.path, rules: activeRules });
    if (!result.flagged) continue;
    items.push({
      path: article.path,
      slug: article.slug ?? article.path.replace(/^.*\//, '').replace(/\.md$/i, ''),
      title: article.title ?? null,
      status: 'pending_review',
      action: 'hold_for_review',
      severity: result.severity,
      categories: result.categories,
      matchCount: result.matchCount,
      checksum: sha256(Buffer.from(article.body, 'utf8')),
      findings: result.matches.slice(0, 10),
    });
    diagnostics.push(makeDiagnostic({
      code: 'COMPLIANCE_REVIEW_REQUIRED',
      message: `${article.path} flagged (${result.categories.join(', ')}); held for review`,
      severity: 'warning',
      path: article.path,
      hint: 'Review findings in data/review-queue.json before publishing.',
    }));
  }
  items.sort((a, b) => a.path.localeCompare(b.path));
  return {
    schemaVersion,
    generatedOn,
    policy: 'flag_for_review',
    defaultAction: 'hold_for_review',
    counts: {
      scanned: articles.length,
      queued: items.length,
      publishAllowed: articles.length - items.length,
      byCategory: items.reduce((acc, item) => {
        for (const category of item.categories) acc[category] = (acc[category] ?? 0) + 1;
        return acc;
      }, {}),
    },
    items,
    diagnostics,
  };
}

export async function writeReviewQueue(queue, queuePath = join(process.cwd(), REVIEW_QUEUE_PATH)) {
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(join(queuePath, '..'), { recursive: true });
  await writeFile(queuePath, `${JSON.stringify(queue, null, 2)}\n`, 'utf8');
  return queuePath;
}
