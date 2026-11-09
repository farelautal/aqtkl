#!/usr/bin/env node
/**
 * CLI entry point for the Markdown sanitization, link integrity, and
 * compliance review-queue audit.
 *
 * Usage: node scripts/audit-content.mjs [--dry-run] [--no-write] [--json]
 */

import { auditContent } from '../src/content/audit/index.mjs';
import { formatDiagnostics } from '../src/core/errors/index.mjs';
import { EXIT_CODES } from '../src/core/errors/index.mjs';

