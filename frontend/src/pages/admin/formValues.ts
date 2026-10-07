// Row <-> form values <-> request body for the generic admin form (unit-tested).
import type { Point } from '../../api/sceneTypes';
import type { EntityConfig, FieldConfig, Row } from './entities';

/** Form state per field: strings for inputs, string ids for selects, points for maps. */
export type FormValue = string | number | boolean | null | string[] | Point[];
export type FormValues = Record<string, FormValue>;

function toPoints(v: unknown): Point[] {
  return Array.isArray(v) ? v.map((p) => [Number(p[0]), Number(p[1])] as Point) : [];
}

function initial(field: FieldConfig, raw: unknown): FormValue {
  switch (field.kind) {
    case 'text':
    case 'color':
      return typeof raw === 'string' ? raw : '';
    case 'password':
      return '';
    case 'time':
      return typeof raw === 'string' ? raw.slice(0, 5) : '';
    case 'number':
      return typeof raw === 'number' ? raw : '';
    case 'select':
    case 'ref':
      return raw === null || raw === undefined ? null : String(raw);
    case 'multiselect':
    case 'multiref':
      return Array.isArray(raw) ? raw.map(String) : [];
    case 'polygon':
      return toPoints(raw);
    case 'point':
      return [];
    case 'bool':
      return raw === undefined ? true : Boolean(raw);
    case 'json':
      return JSON.stringify(raw ?? {}, null, 2);
  }
}

/** Form values for an existing row, or defaults for a new one. */
export function initValues(config: EntityConfig, row?: Row): FormValues {
  const values: FormValues = {};
  for (const f of config.fields) {
    if (f.kind === 'point') {
      const x = row?.[f.x];
      const y = row?.[f.y];
      values[f.name] = typeof x === 'number' && typeof y === 'number' ? [[x, y]] : [];
      continue;
    }
    values[f.name] = initial(f, row ? row[f.name] : f.default);
  }
  return values;
}

export class FormErrors extends Error {
  readonly fields: Record<string, string>;

  constructor(fields: Record<string, string>) {
    super(Object.values(fields).join('; '));
    this.fields = fields;
  }
}

/** Value to send, or `undefined` to leave the field out of the body. */
function convert(field: FieldConfig, v: FormValue, editing: boolean): unknown {
  switch (field.kind) {
    case 'text':
    case 'color':
    case 'time':
      return v;
    case 'password':
      return v === '' && editing ? undefined : v;
    case 'number':
      if (v === '' || v === null) return field.nullable ? null : undefined;
      return Number(v);
    case 'select':
      return v === null ? undefined : field.numeric ? Number(v) : v;
    case 'ref':
      return v === null || v === '' ? null : Number(v);
    case 'multiselect':
      return v;
    case 'multiref':
      return (v as string[]).map(Number);
    case 'polygon':
      return v;
    case 'bool':
      return Boolean(v);
    case 'json':
      return JSON.parse(String(v || '{}'));
    case 'point':
      return undefined; // expanded by toBody
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Request body: everything on create; only changed fields on edit.
 * Throws FormErrors for client-side problems (missing required, bad JSON).
 */
export function toBody(
  config: EntityConfig,
  values: FormValues,
  original?: Row,
): Record<string, unknown> {
  const editing = original !== undefined;
  const body: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of config.fields) {
    const v = values[f.name];
    if (f.kind === 'point') {
      const [point] = v as Point[];
      if (!point) {
        if (f.required) errors[f.x] = 'Поставьте точку на карте';
        continue;
      }
      body[f.x] = point[0];
      body[f.y] = point[1];
      continue;
    }
    const needed = f.required || (f.createOnly && !editing);
    const empty = v === '' || v === null || (Array.isArray(v) && v.length === 0);
    if (needed && empty) {
      errors[f.name] = 'Поле обязательно';
      continue;
    }
    let out: unknown;
    try {
      out = convert(f, v, editing);
    } catch {
      errors[f.name] = 'Некорректный JSON';
      continue;
    }
    if (out !== undefined) body[f.name] = out;
  }
  if (Object.keys(errors).length) throw new FormErrors(errors);
  if (!editing) return body;
  return Object.fromEntries(Object.entries(body).filter(([k, v]) => !same(v, original[k])));
}
