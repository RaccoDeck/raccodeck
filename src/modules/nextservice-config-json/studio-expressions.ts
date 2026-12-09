import { parse, type Expression } from 'acorn';

export type LogicNode =
  | { kind: 'literal'; value: string | number | boolean | null }
  | { kind: 'reference'; path: string }
  | { kind: 'compare'; operator: '==' | '!=' | '===' | '!==' | '<' | '<=' | '>' | '>='; left: LogicNode; right: LogicNode }
  | { kind: 'group'; operator: '&&' | '||'; children: LogicNode[] }
  | { kind: 'not'; child: LogicNode }
  | { kind: 'branch'; test: LogicNode; yes: LogicNode; no: LogicNode };

type Primitive = string | number | boolean | null;
export type LogicParseResult = { supported: boolean; node?: LogicNode; error?: string; wrapped: boolean };
export type LogicResult = { resolved: boolean; value?: unknown; reason?: string };

const MAX_LENGTH = 32_768;
const MAX_NODES = 512;
const MAX_DEPTH = 64;
const COMPARISONS = new Set(['==', '!=', '===', '!==', '<', '<=', '>', '>=']);
const FORBIDDEN_PATH_PARTS = new Set(['__proto__', 'constructor', 'prototype']);

// Diagnostics are host-independent parser output. The host owns UI localization.
function isPrimitive(value: unknown): value is Primitive {
  return value === null || typeof value === 'boolean' || typeof value === 'string'
    || (typeof value === 'number' && Number.isFinite(value));
}

function validReference(path: string): boolean {
  return /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(path)
    && path.split('.').every(part => !FORBIDDEN_PATH_PARTS.has(part));
}

function budget() {
  let count = 0;
  return (depth: number) => {
    if (++count > MAX_NODES || depth > MAX_DEPTH) throw new Error('Condition exceeds the visual editor complexity limit.');
  };
}

/** Parse only the supported expression subset. Acorn parses syntax; nothing is executed. */
export function parseLogic(input: string): LogicParseResult {
  const trimmed = input.trim();
  const wrapped = trimmed.startsWith('${') && trimmed.endsWith('}');
  const source = wrapped ? trimmed.slice(2, -1).trim() : trimmed;
  try {
    if (!source || input.length > MAX_LENGTH) throw new Error('Condition is empty or exceeds the visual editor size limit.');
    let hasComment = false;
    const program = parse(`(${source})`, { ecmaVersion: 2022, onComment: () => { hasComment = true; } });
    const statement = program.body[0];
    if (hasComment || program.body.length !== 1 || statement.type !== 'ExpressionStatement') {
      throw new Error('Only a single expression without comments is supported.');
    }
    const check = budget();
    const convert = (expression: Expression, depth: number): LogicNode => {
      check(depth);
      switch (expression.type) {
        case 'Literal':
          if (!isPrimitive(expression.value)) break;
          return { kind: 'literal', value: expression.value };
        case 'Identifier':
          if (!validReference(expression.name)) break;
          return { kind: 'reference', path: expression.name };
        case 'MemberExpression': {
          if (expression.computed || expression.optional || expression.property.type !== 'Identifier' || expression.object.type === 'Super') break;
          const object = convert(expression.object, depth + 1);
          if (object.kind !== 'reference') break;
          const path = `${object.path}.${expression.property.name}`;
          if (!validReference(path)) break;
          return { kind: 'reference', path };
        }
        case 'BinaryExpression':
          if (!COMPARISONS.has(expression.operator)) break;
          return { kind: 'compare', operator: expression.operator as Extract<LogicNode, { kind: 'compare' }>['operator'],
            left: convert(expression.left as Expression, depth + 1), right: convert(expression.right, depth + 1) };
        case 'LogicalExpression': {
          if (expression.operator !== '&&' && expression.operator !== '||') break;
          const operator = expression.operator;
          const children = [convert(expression.left, depth + 1), convert(expression.right, depth + 1)]
            .flatMap(node => node.kind === 'group' && node.operator === operator ? node.children : [node]);
          return { kind: 'group', operator, children };
        }
        case 'UnaryExpression': {
          if (expression.operator === '!') return { kind: 'not', child: convert(expression.argument, depth + 1) };
          if (expression.operator === '-' && expression.argument.type === 'Literal'
            && typeof expression.argument.value === 'number' && Number.isFinite(expression.argument.value)) {
            return { kind: 'literal', value: -expression.argument.value };
          }
          break;
        }
        case 'ConditionalExpression':
          return { kind: 'branch', test: convert(expression.test, depth + 1), yes: convert(expression.consequent, depth + 1), no: convert(expression.alternate, depth + 1) };
      }
      throw new Error(`Unsupported expression syntax: ${expression.type}. Keep this condition in Source.`);
    };
    return { supported: true, node: convert(statement.expression, 0), wrapped };
  } catch (error) {
    return { supported: false, wrapped, error: error instanceof Error ? error.message : 'Unsupported condition.' };
  }
}

/** Deliberately parenthesize composed nodes so edits cannot change precedence. */
export function printLogic(node: LogicNode, wrapped = false): string {
  const check = budget();
  const print = (current: LogicNode, depth: number): string => {
    check(depth);
    switch (current.kind) {
      case 'literal':
        if (isPrimitive(current.value)) return JSON.stringify(current.value);
        break;
      case 'reference':
        if (validReference(current.path)) return current.path;
        break;
      case 'compare':
        if (COMPARISONS.has(current.operator)) return `(${print(current.left, depth + 1)} ${current.operator} ${print(current.right, depth + 1)})`;
        break;
      case 'group':
        if ((current.operator === '&&' || current.operator === '||') && current.children.length >= 2) {
          return `(${current.children.map(child => print(child, depth + 1)).join(` ${current.operator} `)})`;
        }
        break;
      case 'not': return `!(${print(current.child, depth + 1)})`;
      case 'branch': return `(${print(current.test, depth + 1)} ? ${print(current.yes, depth + 1)} : ${print(current.no, depth + 1)})`;
    }
    throw new Error('Invalid condition node.');
  };
  const expression = print(node, 0);
  if (expression.length > MAX_LENGTH) throw new Error('Condition exceeds the visual editor size limit.');
  return wrapped ? '${ ' + expression + ' }' : expression;
}

function readReference(path: string, context: unknown): Primitive {
  let value = context;
  for (const part of path.split('.')) {
    if (value === null || typeof value !== 'object') throw new Error(`Missing sample value: ${path}.`);
    const descriptor = Object.getOwnPropertyDescriptor(value, part);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new Error(`Missing or unsupported sample value: ${path}.`);
    value = descriptor.value;
  }
  if (!isPrimitive(value)) throw new Error(`Sample value must be a primitive: ${path}.`);
  return value;
}

function compare(operator: Extract<LogicNode, { kind: 'compare' }>['operator'], left: Primitive, right: Primitive): boolean {
  // Both operands have already been constrained to primitives, avoiding object coercion.
  const looseEqual = () => left === right || (left !== null && right !== null
    && typeof left !== typeof right && Number(left) === Number(right));
  switch (operator) {
    case '==': return looseEqual();
    case '!=': return !looseEqual();
    case '===': return left === right;
    case '!==': return left !== right;
  }
  const a = typeof left === 'string' && typeof right === 'string' ? left : Number(left);
  const b = typeof left === 'string' && typeof right === 'string' ? right : Number(right);
  switch (operator) {
    case '<': return a < b;
    case '<=': return a <= b;
    case '>': return a > b;
    case '>=': return a >= b;
  }
}

/** Evaluate supplied primitive context with JS short-circuit and comparison semantics. */
export function evaluateLogic(node: LogicNode, context: unknown): LogicResult {
  try {
    printLogic(node); // Validate user-edited models too, including unvisited branches and cycles.
    const evaluate = (current: LogicNode): Primitive => {
      switch (current.kind) {
        case 'literal': return current.value;
        case 'reference': return readReference(current.path, context);
        case 'compare': return compare(current.operator, evaluate(current.left), evaluate(current.right));
        case 'not': return !evaluate(current.child);
        case 'branch': return evaluate(current.test) ? evaluate(current.yes) : evaluate(current.no);
        case 'group': {
          let value = evaluate(current.children[0]);
          for (const child of current.children.slice(1)) {
            if (current.operator === '&&' ? !value : Boolean(value)) return value;
            value = evaluate(child);
          }
          return value;
        }
      }
    };
    return { resolved: true, value: evaluate(node) };
  } catch (error) {
    return { resolved: false, reason: error instanceof Error ? error.message : 'Condition could not be resolved.' };
  }
}
