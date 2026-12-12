import { ChartTypes, ChartWidgetConfig } from './charts';

export interface DashboardType {
  id?: string;
  title: string;
  description?: string;
  base_id: string;
  fk_workspace_id?: string;
  meta?: any;
  order?: number;
  /** Base-level sidebar section this dashboard is grouped under. */
  fk_base_section_id?: string | null;
  created_at?: string;
  updated_at?: string;
  created_by?: string;
  owned_by?: string;

  password?: string;
  fk_custom_url_id?: string;
  uuid?: string;

  /**
   * Transient (response-only): true when an explicit DASHBOARD_VISIBILITY
   * restriction exists. Set by dashboardGet/dashboardList so the client can
   * disable the public-share toggle (sharing is refused server-side while
   * this is true). Mirrors Document `has_visibility_permission`.
   */
  has_visibility_permission?: boolean;
}

export enum WidgetTypes {
  CHART = 'chart',
  METRIC = 'metric',
  GAUGE = 'gauge',
  TEXT = 'text',
  TABLE = 'table',
  IFRAME = 'iframe',
  PIVOT = 'pivot',
}

/**
 * Widget types rendering a server-computed AGGREGATE rather than record rows.
 * Backend room resolution and the frontend dashboard subscriptions must agree
 * on the set, so it lives here. A predicate, not a Set: an enum-valued const at
 * module scope breaks the frontend's Rollup build.
 */
export function isAggregateWidgetType(
  type: string | null | undefined
): boolean {
  return (
    type === WidgetTypes.CHART ||
    type === WidgetTypes.METRIC ||
    type === WidgetTypes.GAUGE ||
    type === WidgetTypes.PIVOT
  );
}

export const WidgetChartLabelMap = {
  [ChartTypes.BAR]: 'Bar Chart',
  [ChartTypes.LINE]: 'Line Chart',
  [ChartTypes.PIE]: 'Pie Chart',
  [ChartTypes.DONUT]: 'Donut Chart',
  [ChartTypes.SCATTER]: 'Scatter Plot',
  [ChartTypes.TREEMAP]: 'Treemap',
  [ChartTypes.FUNNEL]: 'Funnel Chart',
  [WidgetTypes.TABLE]: 'Table',
  [WidgetTypes.METRIC]: 'Metric',
  [WidgetTypes.GAUGE]: 'Gauge',
  [WidgetTypes.TEXT]: 'Text',
  [WidgetTypes.IFRAME]: 'iFrame',
};

export enum WidgetDataSourceTypes {
  VIEW = 'view',
  MODEL = 'model',
  FILTER = 'filter',
}

export interface TableWidgetConfig {
  dataSource?: WidgetDataSourceTypes;
  columns?: string[];
}

export interface MetricWidgetConfig {
  dataSource?: WidgetDataSourceTypes;
  /** Interface dashboards: `false` hides the widget title. */
  show_title?: boolean;
  metric: {
    type: 'count' | 'summary';
    column_id?: string;
    aggregation: 'sum' | 'avg' | 'count' | 'min' | 'max';
  };
  appearance: {
    type: 'default' | 'filled' | 'coloured';
    theme:
      | 'gray'
      | 'red'
      | 'green'
      | 'yellow'
      | 'pink'
      | 'blue'
      | 'orange'
      | 'maroon'
      | 'purple';
  };
}

export interface GaugeRange {
  color: string;
  min: number;
  max: number;
  label?: string;
}

export interface GaugeWidgetConfig {
  dataSource?: WidgetDataSourceTypes;
  metric: {
    type: 'count' | 'summary';
    column_id?: string;
    aggregation: 'sum' | 'avg' | 'count' | 'min' | 'max';
  };
  appearance: {
    ranges?: GaugeRange[];
    showValue: boolean;
  };
}

export enum TextWidgetTypes {
  Markdown = 'markdown',
  Text = 'text',
}

/** Optional tinted-card treatment for text widgets; absence renders plain */
export type TextWidgetCallout = 'info' | 'success' | 'warning' | 'accent';

interface TextWidgetConfigMarkdown {
  content: string;
  type: TextWidgetTypes.Markdown;
  formatting: {
    horizontalAlign: 'flex-start' | 'center' | 'flex-end';
    verticalAlign: 'flex-start' | 'center' | 'flex-end';
  };
  appearance?: {
    callout?: TextWidgetCallout;
  };
}

interface TextWidgetConfigText {
  content: string;
  type: TextWidgetTypes.Text;
  formatting: {
    horizontalAlign: 'flex-start' | 'center' | 'flex-end';
    verticalAlign: 'flex-start' | 'center' | 'flex-end';
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strikethrough: boolean;
  };
  appearance: {
    font: {
      family: string;
      weight: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
      size: number;
      lineHeight: number;
    };
    color: string;
    callout?: TextWidgetCallout;
  };
}

export type TextWidgetConfig = TextWidgetConfigMarkdown | TextWidgetConfigText;

export interface IframeWidgetConfig {
  url: string;
  allowFullscreen?: boolean;
}

/** One pivot axis — the field it groups by plus optional client-side ordering. */
export interface PivotAxisConfig {
  fieldId?: string;
  sortBy?: 'group' | 'value';
  sortOrder?: 'asc' | 'desc';
  showTotals?: boolean;
}

export interface PivotWidgetConfig {
  /** Row dimension (required to render). */
  rows?: PivotAxisConfig;
  /** Optional column dimension — omit for a single-column count list. */
  columns?: PivotAxisConfig;
  /** Cell click-through to the underlying records (builders can disable). */
  clickThrough?: boolean;
}

export type WidgetConfig =
  | ChartWidgetConfig
  | TableWidgetConfig
  | MetricWidgetConfig
  | GaugeWidgetConfig
  | TextWidgetConfig
  | IframeWidgetConfig
  | PivotWidgetConfig;

export interface CommonWidgetType {
  id: string;
  title: string;
  description?: string;
  fk_dashboard_id: string;
  fk_model_id?: string;
  fk_view_id?: string;
  type: WidgetTypes;
  config?: WidgetConfig;
  meta?: any;
  order?: number;
  position?: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  error?: boolean;
  created_at?: string;
  updated_at?: string;

  base_id: string;
  fk_workspace_id: string;
}

export interface ChartWidgetType<C extends ChartTypes = ChartTypes>
  extends CommonWidgetType {
  type: WidgetTypes.CHART;
  config: ChartWidgetConfig<C>;
}

export interface TableWidgetType extends CommonWidgetType {
  type: WidgetTypes.TABLE;
  config: TableWidgetConfig;
}

export interface MetricWidgetType extends CommonWidgetType {
  type: WidgetTypes.METRIC;
  config: MetricWidgetConfig;
}

export interface GaugeWidgetType extends CommonWidgetType {
  type: WidgetTypes.GAUGE;
  config: GaugeWidgetConfig;
}

export interface TextWidgetType extends CommonWidgetType {
  type: WidgetTypes.TEXT;
  config: TextWidgetConfig;
}

export interface IframeWidgetType extends CommonWidgetType {
  type: WidgetTypes.IFRAME;
  config: IframeWidgetConfig;
}

export interface PivotWidgetType extends CommonWidgetType {
  type: WidgetTypes.PIVOT;
  config: PivotWidgetConfig;
}

export type WidgetType<T extends WidgetTypes = WidgetTypes> =
  T extends WidgetTypes.CHART
    ? ChartWidgetType
    : T extends WidgetTypes.TABLE
    ? TableWidgetType
    : T extends WidgetTypes.METRIC
    ? MetricWidgetType
    : T extends WidgetTypes.GAUGE
    ? GaugeWidgetType
    : T extends WidgetTypes.TEXT
    ? TextWidgetType
    : T extends WidgetTypes.IFRAME
    ? IframeWidgetType
    : T extends WidgetTypes.PIVOT
    ? PivotWidgetType
    : never;

export type AnyWidgetType =
  | ChartWidgetType
  | TableWidgetType
  | MetricWidgetType
  | GaugeWidgetType
  | TextWidgetType
  | IframeWidgetType
  | PivotWidgetType;

export type Widget<
  T extends WidgetType = WidgetType,
  C extends ChartTypes = ChartTypes
> = T extends ChartWidgetType
  ? ChartWidgetType<C>
  : T extends TableWidgetType
  ? TableWidgetType
  : T extends MetricWidgetType
  ? MetricWidgetType
  : T extends GaugeWidgetType
  ? GaugeWidgetType
  : T extends TextWidgetType
  ? TextWidgetType
  : T extends IframeWidgetType
  ? IframeWidgetType
  : never;

export interface IWidget {
  id?: string;
  title: string;
  description?: string;
  fk_dashboard_id: string;

  // fk_model_id && fk_view_id
  fk_model_id?: string;
  fk_view_id?: string;

  type: WidgetTypes;
  config?: any;
  meta?: any;
  order?: number;
  error?: boolean;
  position?: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  created_at?: string;
  updated_at?: string;

  base_id: string;
  fk_workspace_id: string;
}

export * from './charts';
export * from './widgetUtils';
