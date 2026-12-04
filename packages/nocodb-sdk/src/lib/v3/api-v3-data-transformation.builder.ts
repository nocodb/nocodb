import UITypes, {
  checkboxIconList,
  durationOptions,
  isLinksOrLTAR,
  ratingIconList,
} from '~/lib/UITypes';
import { LongTextAiMetaProp, VIEW_GRID_DEFAULT_WIDTH } from '~/lib/globals';
import { parseProp } from '~/lib/helperFunctions';
import {
  isRollupColOptions,
  isRollupFormula,
  ROLLUP_FORMULA_FUNCTION,
} from '~/lib/formula/rollupFormula';
import {
  resolveColumnSeparator,
  SeparatorType,
} from '~/lib/columnHelper/utils';
import type {
  ColumnType,
  FieldV3Type,
  FilterGroupV3Type,
  FilterType,
  FilterV3Type,
  SortType,
} from '~/lib/Api';

/**
 * Minimal view-column shape used by the transformation builder.
 * Backend model types (GridViewColumn, GalleryViewColumn, etc.) all satisfy this.
 */
export interface ViewColumnTransformType {
  fk_column_id?: string;
  width?: string | number;
  show?: boolean | number;
  formatting?: Record<string, any>;
  label?: string;
  help?: string;
  description?: string;
  required?: boolean | number;
  aggregation?: string;
  [key: string]: any;
}

// Utility type to map input type to corresponding output type
type MatchInputToOutput<TInput, TOutput> = TInput extends any[]
  ? TOutput[]
  : TOutput;

const convertToSnakeCase = (str: string) => {
  return str.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
};
const convertToCamelCase = (str: string) => {
  return str.replace(/_([a-z])/g, (_, letter) => `${letter.toUpperCase()}`);
};

const columnsWithOptions = [
  UITypes.Lookup,
  UITypes.Links,
  UITypes.LinkToAnotherRecord,
  UITypes.Rollup,
  UITypes.Lookup,
  UITypes.Barcode,
  UITypes.Formula,
  UITypes.QrCode,
  UITypes.Button,
  UITypes.LongText,
];

export class ApiV3DataTransformationBuilder<
  Input = Record<string, unknown>,
  Output = Input
> {
  private transformations: Array<(data: any) => any> = [];

  // Populated by filterColumns on each build(); see getDroppedKeys().
  private droppedKeys: string[] = [];

  remapColumns<S = Input, T = Output>(mappings: Record<string, string>): this {
    this.transformations.push((data: S) => {
      return Object.entries(data).reduce<T>((result, [key, value]) => {
        const newKey = mappings[key] || key;
        result[newKey] = value;
        return result;
      }, {} as T);
    });
    return this;
  }

  filterColumns<S = Input, T = Output>(
    args: Partial<{ allowed: string[] } | { excluded: string[] }>
  ): this {
    this.transformations.push((data: S) => {
      return Object.keys(data)
        .filter((key) => {
          const keep =
            'allowed' in args
              ? args.allowed.includes(key)
              : 'excluded' in args
              ? !args.excluded.includes(key)
              : true;
          if (!keep && data[key] !== undefined) this.droppedKeys.push(key);
          return keep;
        })
        .reduce<T>((result, key) => {
          result[key] = data[key];
          return result;
        }, {} as T);
    });
    return this;
  }

  metaTransform<S = Input, T = Output>({
    snakeCase = true,
    camelCase = false,
    mappings = {},
    metaProps = ['meta'],
    skipTransformFor,
    skipfn,
    ...rest
  }: {
    snakeCase?: boolean;
    camelCase?: boolean;
    mappings?: Record<string, string>;
    metaProps?: string[];
    skipTransformFor?: string[];
    skipfn?: (data: any) => boolean;
  } & Partial<{ allowed: string[] } | { excluded: string[] }> = {}): this {
    this.transformations.push((data: S) => {
      const result = { ...data };

      // iterate and update properties of metaProps only
      for (const prop of metaProps) {
        if (result[prop]) {
          if (typeof result[prop] === 'string') {
            try {
              result[prop] = JSON.parse(result[prop]);
            } catch {}
          } else {
            result[prop] = { ...result[prop] };
          }

          result[prop] = Object.entries(result[prop])
            .filter(([key]) => {
              if ('excluded' in rest) {
                return !rest.excluded.includes(key);
              }

              if ('allowed' in rest) {
                return rest.allowed.includes(key);
              }

              return true;
            })
            .reduce<T>((result, [key, value]) => {
              let newKey = mappings[key] || key;

              if (
                (skipTransformFor && skipTransformFor.includes(newKey)) ||
                (skipfn && skipfn(data))
              ) {
                result[newKey] = value;
                return result;
              }
              if (camelCase) {
                newKey = convertToCamelCase(newKey);
              } else if (snakeCase) {
                newKey = convertToSnakeCase(newKey);
              }

              result[newKey] = value;
              return result;
            }, {} as T);
        }
      }
      return result;
    });
    return this;
  }

  customTransform<S = Input, T = Output>(transformFn: (data: S) => T): this {
    this.transformations.push(transformFn);
    return this;
  }

  /**
   * Keys `filterColumns` removed during the last `build()`.
   *
   * A write allowlist that omits a key the request schema accepts drops it
   * with no error, so a 200 response reads the same whether the value was
   * applied or ignored. Callers that need to tell those apart read this.
   */
  getDroppedKeys(): string[] {
    return [...new Set(this.droppedKeys)];
  }

  build(data: Input | Input[]): MatchInputToOutput<Input, Output> {
    this.droppedKeys = [];
    if (Array.isArray(data)) {
      return data.map((item) =>
        this.transformations.reduce(
          (result, transform) => transform(result),
          item
        )
      ) as MatchInputToOutput<Input, Output>;
    }
    return this.transformations.reduce(
      (result, transform) => transform(result),
      data
    ) as MatchInputToOutput<Input, Output>;
  }

  excludeNulls<S = Input, T = Output>() {
    this.transformations.push((data: S) => {
      return Object.entries(data).reduce<T>((result, [key, value]) => {
        if (value !== null) {
          result[key] = value;
        }
        return result;
      }, {} as T);
    });
    return this;
  }

  excludeEmptyObject<S = Input, T = Output>() {
    this.transformations.push((data: S) => {
      return Object.entries(data).reduce<T>((result, [key, value]) => {
        if (typeof value !== 'object' || Object.keys(value ?? {}).length > 0) {
          result[key] = value;
        }
        return result;
      }, {} as T);
    });
    return this;
  }

  transformToBoolean<S = Input, T = Output>(booleanProps: string[]) {
    this.transformations.push((data: S) => {
      return Object.entries(data).reduce<T>((result, [key, value]) => {
        if (booleanProps.includes(key)) {
          result[key] = !!value;
        } else {
          result[key] = value;
        }
        return result;
      }, {} as T);
    });
    return this;
  }

  nestedExtract<S = Input, T = Output>(
    nestedExtract: Record<string, string[]>
  ) {
    this.transformations.push((data: S): T => {
      const result = { ...data };
      Object.entries(nestedExtract).forEach(([key, path]) => {
        const value = path.reduce((acc, key) => acc?.[key], result);
        result[key] = value;
      });
      return result as unknown as T;
    });
  }

  orderProps<S = Input | Output, T = Output>(order: string[]) {
    // order props by order column and missing one keep at the end
    this.transformations.push((data: S) => {
      // Initialize the ordered object with properties based on the order array
      const ordered = order.reduce((acc, key) => {
        if (key in (data as object)) {
          acc[key] = data[key];
        }
        return acc;
      }, {} as T);

      // Add remaining properties from data that are not in the order array
      Object.keys(data).forEach((key) => {
        if (!order.includes(key)) {
          ordered[key as keyof T] = data[key];
        }
      });

      return ordered;
    });
    return this;
  }
}

export const builderGenerator = <
  Input = Record<string, unknown>,
  Output = Input
>({
  mappings,
  transformFn,
  meta,
  excludeNullProps = true,
  excludeEmptyObjectProps = false,
  booleanProps,
  nestedExtract,
  ...rest
}: {
  mappings?: Record<string, string>;
  transformFn?: (data: any) => any;
  nestedExtract?: Record<string, string[]>;
  excludeNullProps?: boolean;
  excludeEmptyObjectProps?: boolean;
  booleanProps?: string[];
  orderProps?: string[];
  meta?: {
    snakeCase?: boolean;
    camelCase?: boolean;
    mappings?: Record<string, string>;
    metaProps?: string[];
    skipTransformFor?: string[];
    skipfn?: (data: any) => boolean;
  } & Partial<{ allowed: string[] } | { excluded: string[] }>;
} & Partial<
  { allowed: string[] } | { excluded: string[] }
>): (() => ApiV3DataTransformationBuilder<Input, Output>) => {
  return () => {
    const builder = new ApiV3DataTransformationBuilder<Input, Output>();
    if (nestedExtract) {
      builder.nestedExtract(nestedExtract);
    }

    if (excludeNullProps) {
      builder.excludeNulls();
    }

    if (excludeEmptyObjectProps) {
      builder.excludeEmptyObject();
    }

    if (booleanProps) {
      builder.transformToBoolean(booleanProps);
    }

    if ('allowed' in rest || 'excluded' in rest) {
      builder.filterColumns(rest);
    }

    if ('orderProps' in rest) {
      builder.orderProps(rest.orderProps);
    }
    if (meta) {
      builder.metaTransform(meta);
    }
    if (mappings) {
      builder.remapColumns(mappings);
    }
    if (transformFn) {
      builder.customTransform(transformFn);
    }
    return builder;
  };
};

export const colOptionBuilder = builderGenerator({
  allowed: [
    'formula_raw',
    'fk_qr_value_column_id',
    'fk_barcode_value_column_id',
    'fk_related_model_id',
    'fk_related_base_id',
    'type',
    'fk_relation_column_id',
    'fk_rollup_column_id',
    'fk_lookup_column_id',
    'rollup_function',
    'rollup_formula',
    'fk_webhook_id',
    // Button. Without these the v3 read cannot report which script an action
    // button runs, which integration an AI button uses, or how any button is
    // labelled — and the object it returns then fails `FieldOptions_Button` on
    // the way back in.
    'fk_script_id',
    'fk_integration_id',
    'output_column_ids',
    'label',
    'color',
    'theme',
    'icon',
  ],
  mappings: {
    formula_raw: 'formula',
    rollup_formula: 'formula',
    fk_qr_value_column_id: 'qrcode_value_field_id',
    fk_barcode_value_column_id: 'barcode_value_field_id',

    fk_related_model_id: 'related_table_id',
    fk_related_base_id: 'related_base_id',

    fk_relation_column_id: 'related_field_id',
    fk_rollup_column_id: 'related_table_rollup_field_id',
    fk_lookup_column_id: 'related_table_lookup_field_id',
    related_table_rollup_field_id: 'fk_rollup_column_id',

    fk_webhook_id: 'button_hook_id',
    fk_script_id: 'script_id',
    fk_integration_id: 'integration_id',
  },
});

export const columnBuilder = builderGenerator<ColumnType, FieldV3Type>({
  allowed: [
    'id',
    'title',
    'uidt',
    'cdf',
    'description',
    'meta',
    'colOptions',
    'fk_model_id',
    'system',
    'unique',
  ],
  mappings: {
    uidt: 'type',
    cdf: 'default_value',
    meta: 'options',
    fk_model_id: 'table_id',
  },
  excludeNullProps: true,
  booleanProps: ['unique'], // Ensure unique is always included even if false
  meta: {
    snakeCase: true,
    metaProps: ['meta'],
    mappings: {
      is12hrFormat: '12hr_format',
      separator: 'separator',
      // legacy V2 boolean — mapped into `options.locale_string` so the read
      // path below can fold it into the canonical `separator`. It is then
      // dropped, so V3 responses never expose `locale_string`.
      isLocaleString: 'locale_string',
      richMode: 'rich_text',
      [LongTextAiMetaProp]: 'generate_text_using_ai',
      isDisplayTimezone: 'display_timezone',
      is_multi: 'allow_multiple_users',
      is_progress: 'show_as_progress',
      max: 'max_value',
    },
    excluded: [
      'defaultViewColOrder',
      'defaultViewColVisibility',
      'singular',
      'plural',
      // Written by earlier v3 writes and ignored by the backend; it would
      // shadow the camelCase keys the backend reads.
      'enable_conditions',
      'use_recursive_evaluation',
    ],
    skipTransformFor: [
      'currency_locale',
      'currency_code',
      'icon',
      'iconIdx',
      'duration',
    ],
  },
  transformFn: (data) => {
    let options: Record<string, any> = data.options || {};
    if (data.colOptions) {
      switch (data.type) {
        case UITypes.SingleSelect:
        case UITypes.MultiSelect:
          {
            const choices = data.colOptions.options.map((opt) => {
              const res: Record<string, unknown> = {
                title: opt.title,
                color: opt.color,
              };
              if (opt.id) res.id = opt.id;
              if (opt.description) res.description = opt.description;
              return res;
            });
            options.choices = choices;
          }
          break;
        default:
          {
            const additionalOptions =
              colOptionBuilder().build(data.colOptions) || {};
            Object.assign(options, additionalOptions);
          }
          break;
      }
    }

    if (data.type === UITypes.Checkbox) {
      const { icon, iconIdx, ...rest } = options;
      // extract option meta and include only label and color
      options = rest;

      if (iconIdx) {
        options.icon = checkboxIconList[iconIdx]?.label;
      } else if (icon) {
        options.icon = checkboxIconList.find(
          (ic) => ic.checked === icon?.['checked']
        )?.label;
      }
    } else if (data.type === UITypes.Rating) {
      const { icon, iconIdx, ...rest } = options;

      // extract option meta and include only label and color
      options = rest;

      if (iconIdx !== undefined && iconIdx !== null) {
        options.icon = ratingIconList[iconIdx]?.label;
      } else if (icon) {
        options.icon = ratingIconList.find(
          (ic) => ic.full === icon?.['full']
        )?.label;
      }
    } else if (data.type === UITypes.Duration) {
      const { duration, duration_format, ...rest } = options;
      const durationFormat = duration ?? duration_format;
      // extract option meta and include only label and color
      options = rest;

      if (durationFormat !== undefined && durationFormat !== null) {
        options.duration_format = durationOptions[durationFormat]?.title;
      }
    } else if (data.type === UITypes.Button) {
      const { type, ...rest } = options;

      // Transform button properties based on type
      if (type === 'formula') {
        options = {
          type,
          formula: rest.formula,
          label: rest.label,
          color: rest.color,
          theme: rest.theme,
          icon: rest.icon,
        };
      } else if (type === 'webhook') {
        options = {
          type,
          webhook_id: rest.button_hook_id,
          label: rest.label,
          color: rest.color,
          theme: rest.theme,
          icon: rest.icon,
        };
      } else if (type === 'script') {
        options = {
          type,
          script_id: rest.script_id,
          label: rest.label,
          color: rest.color,
          theme: rest.theme,
          icon: rest.icon,
        };
      } else if (type === 'ai') {
        options = {
          type,
          // An AI button stores its prompt in `formula_raw` (ButtonColumn's
          // `aiProps`), which arrives here mapped to `formula`.
          prompt: rest.prompt ?? rest.formula,
          integration_id: rest.integration_id,
          output_column_ids: rest.output_column_ids,
          label: rest.label,
          color: rest.color,
          theme: rest.theme,
          icon: rest.icon,
        };
      } else if (type === 'url') {
        options = {
          type,
          formula: rest.formula,
          label: rest.label,
          color: rest.color,
          theme: rest.theme,
          icon: rest.icon,
        };
      } else {
        // Fallback to original transformation
        options = { ...rest, button_type: type };
      }
    } else if (data.type === UITypes.LongText) {
      // A NocoAI LongText stores an `AIColumn`, which also declares
      // `fk_integration_id` — so the Button-only widening of
      // `colOptionBuilder.allowed` reaches it too. `FieldOptions_LongText`
      // declares no `integration_id`, so emitting it makes the read fail its
      // own schema on the way back in.
      const { integration_id: _integrationId, ...rest } = options;
      options = rest;
    } else if (isLinksOrLTAR(data.type)) {
      // only a cross-base link names its related base; copied same-base
      // links can carry their own base id
      const { type, related_base_id, ...rest } = options;
      const isCrossBase =
        related_base_id && related_base_id !== data.colOptions?.base_id;
      options = {
        ...rest,
        relation_type: type,
        ...(isCrossBase ? { related_base_id } : {}),
      };
    } else if (data.type === UITypes.Lookup) {
      // Stored as `{ type, value }`; v3 exposes the number plus its type. A
      // legacy plain-number value is never applied, so it is not reported.
      const { lookup_limit: limit, ...rest } = options;
      options = rest;
      delete options.lookup_limit_type;
      if (limit && typeof limit === 'object' && +limit.value > 0) {
        options.lookup_limit = +limit.value;
        options.lookup_limit_type = limit.type === 'last' ? 'last' : 'first';
      }
    }

    // Number/Decimal/Rollup: fold the legacy `isLocaleString` boolean (mapped
    // above into `options.locale_string`) into the canonical `separator` enum,
    // then drop it so V3 responses only expose `separator`.
    if (
      data.type === UITypes.Number ||
      data.type === UITypes.Decimal ||
      data.type === UITypes.Rollup
    ) {
      options.separator = resolveColumnSeparator({
        separator: options.separator,
        isLocaleString: options.locale_string,
      });
      delete options.locale_string;
    }

    // A rollup's formula lives in its colOptions only — the v3 write copies the
    // whole options object into meta, so a stale meta.formula would otherwise
    // read back on a rollup that no longer is a formula
    if (data.type === UITypes.Rollup) {
      const rollupOptions = data.colOptions;
      if (isRollupColOptions(rollupOptions) && isRollupFormula(rollupOptions)) {
        options.formula = rollupOptions.rollup_formula;
      } else {
        // left in meta when it stopped being a formula rollup; sending them
        // back would be rejected for a plain rollup
        delete options.formula;
        delete options.display_type;
        delete options.display_column_meta;
      }
    }

    // exclude rollup function if Links
    if (data.type === UITypes.Links && options && options.rollup_function) {
      options.rollup_function = undefined;
    }

    return {
      ...data,
      colOptions: undefined,
      options: options && Object.keys(options)?.length ? options : undefined,
      // Explicitly preserve unique property
      unique: data.unique,
    };
  },
});

export const columnOptionsV3ToV2Builder = builderGenerator({
  allowed: [
    'formula',
    'qrcode_value_field_id',
    'barcode_value_field_id',
    'relation_type',
    'related_table_id',
    'related_base_id',
    'related_field_id',
    'related_table_rollup_field_id',
    'related_table_lookup_field_id',
    'rollup_function',
    'button_hook_id',
    'script_id',
    'webhook_id',
    'type',
    'prompt',
    'integration_id',
    'output_column_ids',
    'label',
    'color',
    'theme',
    'icon',
  ],
  mappings: {
    formula: 'formula_raw',
    qrcode_value_field_id: 'fk_qr_value_column_id',
    barcode_value_field_id: 'fk_barcode_value_column_id',

    relation_type: 'type',

    button_hook_id: 'fk_webhook_id',
    script_id: 'fk_script_id',
    webhook_id: 'fk_webhook_id',

    // AI button: `prompt` is stored as `formula_raw`. Without these two the
    // write drops both keys (ButtonColumn's `aiProps` never sees them) and the
    // update returns 200 having applied nothing.
    prompt: 'formula_raw',
    integration_id: 'fk_integration_id',

    // parent id we need to extract from the url
    related_table_id: 'childId',
    // cross-base link: the base `related_table_id` lives in
    related_base_id: 'ref_base_id',

    related_field_id: 'fk_relation_column_id',
    related_table_rollup_field_id: 'fk_rollup_column_id',
    related_table_lookup_field_id: 'fk_lookup_column_id',
  },
  transformFn: (data) => {
    // A v3 `formula` button is a URL button; stored as-is, no action handles
    // the type and its formula is dropped.
    if (data.type === 'formula') {
      return { ...data, type: 'url' };
    }
    // Handle button specific transformations
    if (data.type) {
      // For button columns, convert type-specific structure to the V2 format
      if (
        data.type === 'webhook' ||
        data.type === 'script' ||
        data.type === 'ai'
      ) {
        return {
          ...data,
          type: data.type,
        };
      }
    }
    // a rollup's `formula` is its rollup_formula, not a formula field's formula_raw
    if (
      data.rollup_function === ROLLUP_FORMULA_FUNCTION &&
      'formula_raw' in data
    ) {
      const { formula_raw, ...rest } = data;
      return { ...rest, rollup_formula: formula_raw };
    }
    return data;
  },
});

export const columnV3ToV2Builder = builderGenerator<FieldV3Type, ColumnType>({
  allowed: [
    'id',
    'title',
    'type',
    'default_value',
    'options',
    'description',
    'unique',
  ],
  mappings: {
    type: 'uidt',
    default_value: 'cdf',
    options: 'meta',
  },
  meta: {
    snakeCase: false,
    camelCase: true,
    metaProps: ['options', 'meta'],
    mappings: {
      '12hr_format': 'is12hrFormat',
      // legacy V3 field — preserved so older clients sending locale_string
      // still resolve via resolveColumnSeparator on read
      locale_string: 'isLocaleString',
      separator: 'separator',
      rich_text: 'richMode',
      display_timezone: 'isDisplayTimezone',

      // LongText
      generate_text_using_ai: LongTextAiMetaProp,

      allow_multiple_users: 'is_multi',
      show_as_progress: 'is_progress',
      max_value: 'max',

      // Lookup/Rollup/Links read these camelCase keys
      enable_conditions: 'enableConditions',
      use_recursive_evaluation: 'useRecursiveEvaluation',

      // duration_format: 'duration',
    },
    skipfn: (data) => columnsWithOptions.includes(data.uidt || data.type),
    excluded: ['defaultViewColOrder', 'singular', 'plural'],
    skipTransformFor: [
      'currency_locale',
      'currency_code',
      'icon',
      'iconIdx',
      'duration_format',
      // v2 meta keeps these snake_case
      'date_format',
      'time_format',
      'is_multi',
      'is_progress',
      'progress_color',
      'progress_color_conditions',
      'max',
    ],
  },
  transformFn: (data) => {
    const meta: Record<string, any> = data.meta || {};
    let colOptions: any;

    // Display options are stored as `display_column_meta: { meta, custom }`
    // with v2 keys of the display type; a flat object would be ignored by the UI.
    const displayColumnMeta = meta.display_column_meta;
    if (
      [UITypes.Formula, UITypes.Lookup, UITypes.Rollup].includes(data.uidt) &&
      displayColumnMeta &&
      typeof displayColumnMeta === 'object' &&
      !('meta' in displayColumnMeta)
    ) {
      const { custom, ...flat } = displayColumnMeta;
      const displayMeta = meta.display_type
        ? columnV3ToV2Builder().build({
            type: meta.display_type,
            options: flat,
          } as FieldV3Type).meta
        : flat;
      meta.display_column_meta = {
        meta: displayMeta ?? {},
        custom: custom ?? {},
      };
    }

    switch (data.uidt) {
      case UITypes.SingleSelect:
      case UITypes.MultiSelect:
        {
          // when choices not sent, do not override
          if (meta.choices) {
            const choices =
              meta.choices?.map((opt) => {
                const res: Record<string, unknown> = {
                  title: opt.title,
                  color: opt.color,
                };
                if (opt.id) res.id = opt.id;
                if (opt.description !== undefined)
                  res.description = opt.description;
                return res;
              }) ?? [];
            colOptions = { options: choices };
          }
        }
        break;

      default:
        // todo: handle LTAR/Lookup/Rollup
        break;
    }

    if (data.uidt === UITypes.Checkbox) {
      const { icon } = meta as Record<string, any>;

      if (icon) {
        const iconIdx = checkboxIconList.findIndex((ic) => ic.label === icon);
        if (iconIdx !== -1) {
          const { label: _label, ...rest } = checkboxIconList[iconIdx];
          meta.iconIdx = iconIdx;
          meta.icon = rest;
        }
      }
    } else if (data.uidt === UITypes.Rating) {
      const { icon } = meta as Record<string, any>;

      if (icon) {
        const iconIdx = ratingIconList.findIndex((ic) => ic.label === icon);
        if (iconIdx !== -1) {
          const { label: _label, ...rest } = ratingIconList[iconIdx];
          meta.iconIdx = iconIdx;
          meta.icon = rest;
        }
      }
    } else if (data.uidt === UITypes.Duration) {
      const { duration, duration_format } = meta as Record<string, any>;
      const durationFormat = duration ?? duration_format;
      // Case-insensitive: older docs spelled the sub-second formats .S/.SS/.SSS
      const durationIdx = durationOptions.findIndex(
        (d) => d.title.toLowerCase() === String(durationFormat).toLowerCase()
      );
      if (durationIdx > -1) {
        meta.duration = durationIdx;
      }
    }
    // Lookup limit: v3 takes a plain number (+ optional first/last type); the
    // backend only reads the stored `{ type, value }` shape.
    else if (data.uidt === UITypes.Lookup) {
      const { lookup_limit: limit, lookup_limit_type: limitType } =
        meta as Record<string, any>;
      delete meta.lookup_limit_type;
      if (typeof limit === 'number' && limit > 0) {
        meta.lookup_limit = {
          type: limitType === 'last' ? 'last' : 'first',
          value: limit,
        };
      } else if (!limit || typeof limit !== 'object') {
        delete meta.lookup_limit;
      }
    }
    // if multi select then accept array of default values
    else if (data.uidt === UITypes.MultiSelect) {
      data.cdf = Array.isArray(data.cdf) ? data.cdf.join(',') : data.cdf;
    }

    // Number/Decimal/Rollup: normalize legacy `locale_string` boolean into the
    // canonical `separator` enum so column meta has a single source of truth.
    // `separator` wins when both are present. `isLocaleString` is mapped from
    // V3's `locale_string` by metaTransform; we drop it once folded.
    if (
      data.uidt === UITypes.Number ||
      data.uidt === UITypes.Decimal ||
      data.uidt === UITypes.Rollup
    ) {
      const hasSeparator =
        typeof meta.separator === 'string' &&
        (Object.values(SeparatorType) as string[]).includes(meta.separator);
      if (!hasSeparator && typeof meta.isLocaleString === 'boolean') {
        meta.separator = meta.isLocaleString
          ? SeparatorType.CommaPeriod
          : SeparatorType.NonePeriod;
      }
      delete meta.isLocaleString;
    }

    let additionalPayloadData = {};

    if (columnsWithOptions.includes(data.uidt) && data.meta) {
      additionalPayloadData =
        columnOptionsV3ToV2Builder().build(data.meta) || {};
    }

    return {
      ...data,
      colOptions,
      meta: meta || data.meta,
      ...additionalPayloadData,
    };
  },
});

export const sortBuilder = builderGenerator<SortType>({
  allowed: ['id', 'fk_column_id', 'direction', 'order_by', 'enabled'],
  mappings: {
    fk_column_id: 'field_id',
  },
});

export const filterBuilder = builderGenerator<FilterType>({
  allowed: [
    'id',
    'fk_column_id',
    'direction',
    'logical_op',
    'fk_parent_id',
    'comparison_op',
    'comparison_sub_op',
    'value',
    'is_group',
    'fk_related_col_id',
    'fk_value_col_id',
    'enabled',
    'meta',
  ],
  mappings: {
    fk_column_id: 'field_id',
    fk_parent_id: 'parent_id',
    fk_value_col_id: 'value_field_id',
    comparison_op: 'operator',
    comparison_sub_op: 'sub_operator',
  },
  excludeNullProps: true,
  booleanProps: ['is_group', 'enabled'],
  // v3 exposes only `meta.timezone`, as `timezone`
  transformFn: (data) => {
    const timezone = parseProp(data.meta).timezone;
    delete data.meta;
    if (timezone) data.timezone = timezone;
    return data;
  },
});

export const filterRevBuilder = builderGenerator<
  FilterGroupV3Type | FilterV3Type,
  FilterType
>({
  allowed: [
    'id',
    'field_id',
    'parent_id',
    'direction',
    'logical_op',
    'operator',
    'sub_operator',
    'value',
    'is_group',
    'timezone',
  ],
  mappings: {
    field_id: 'fk_column_id',
    parent_id: 'fk_parent_id',
    operator: 'comparison_op',
    sub_operator: 'comparison_sub_op',
  },
  transformFn: (data) => {
    if ('timezone' in data) {
      if (data.timezone) data.meta = { timezone: data.timezone };
      delete data.timezone;
    }
    return data;
  },
});

export const viewColumnBuilder = builderGenerator<
  ViewColumnTransformType[],
  Partial<ViewColumnTransformType>[]
>({
  allowed: [
    'fk_column_id',
    'width',
    'show',
    'formatting',
    'label',
    'help',
    'description',
    'required',
    'aggregation',
  ],
  mappings: {
    fk_column_id: 'field_id',
  },
  excludeNullProps: true,
  booleanProps: ['show', 'required'],
  transformFn: (formattedData) => {
    if (formattedData.width === VIEW_GRID_DEFAULT_WIDTH + 'px') {
      formattedData.width = undefined;
    } else if (
      formattedData.width &&
      typeof formattedData.width === 'string' &&
      formattedData.width !== ''
    ) {
      const numberStrWidth = formattedData.width.replace('px', '').trim();
      const numberWidth = Number(numberStrWidth);
      formattedData.width = !isNaN(numberWidth) ? numberWidth : numberStrWidth;
    }
    if (formattedData.aggregation === 'none') {
      delete formattedData.aggregation;
    }
    return formattedData;
  },
});
