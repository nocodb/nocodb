import { WidgetDataSourceTypes } from './';
import UITypes from '~/lib/UITypes';
import {
  type AllAggregations,
  type NumericalAggregations,
} from '~/lib/aggregationHelper';

export enum ChartTypes {
  BAR = 'bar',
  LINE = 'line',
  PIE = 'pie',
  DONUT = 'donut',
  SCATTER = 'scatter',
  TREEMAP = 'treemap',
  FUNNEL = 'funnel',
}

interface BaseChartConfig {
  chartType: ChartTypes;
  dataSource?: WidgetDataSourceTypes;
  /** Interface dashboards: `false` hides the widget title. */
  show_title?: boolean;
}

interface PieChartDataConfig {
  category: {
    column_id: string;
    orderBy?: 'default' | 'asc' | 'desc';
    categoryLimit?: number;
    includeEmptyRecords?: boolean;
    includeOthers?: boolean;
  };
  value:
    | {
        type: 'count';
      }
    | {
        type: 'summary';
        column_id: string;
        aggregation: typeof AllAggregations;
      };
}

interface PieChartAppearanceConfig {
  size: 'small' | 'medium' | 'large';
  showCountInLegend: boolean;
  showPercentageOnChart: boolean;
  legendPosition: 'top' | 'right' | 'bottom' | 'left' | 'none';
  colorSchema:
    | 'default'
    | 'classic'
    | 'vibrant'
    | 'pastel'
    | 'earth'
    | 'monoBlue'
    | 'custom';
  customColorSchema: {
    color: string;
    label: string;
  }[];
}

interface ChartPermissionConfig {
  allowUserToPrint: boolean;
  allowUsersToViewRecords: boolean;
}

export interface PieChartConfig extends BaseChartConfig {
  chartType: ChartTypes.PIE;
  dataSource?: WidgetDataSourceTypes;
  data: PieChartDataConfig;
  appearance: PieChartAppearanceConfig;
  permissions: ChartPermissionConfig;
}

export interface DonutChartConfig extends BaseChartConfig {
  chartType: ChartTypes.DONUT;
  dataSource?: WidgetDataSourceTypes;
  data: PieChartDataConfig;
  appearance: PieChartAppearanceConfig;
  permissions: ChartPermissionConfig;
}

/**
 * One plotted series of an xy chart — the query path emits one per entry, in
 * order, so a series resolves to its entry by POSITION. Heterogeneous: the
 * axis-level members mean nothing on a left-hand entry.
 */
export interface XYChartYAxisField {
  column_id: string;
  /** Aggregation key, e.g. 'count' / 'sum' / 'avg'. */
  aggregation: string;
  /** Which axis this series plots against. Absent = left. */
  axis?: 'left' | 'right';
  /** Per-series mark, so a right-hand line can ride over bars. Absent = the widget's `chartType`. */
  series_type?: ChartTypes.BAR | ChartTypes.LINE | ChartTypes.SCATTER;
  /** Explicit series colour. Absent = take the appearance palette. */
  color?: string;
  // ── Right-hand entries only ──────────────────────────────────────────────
  /** Axis caption. Absent = the renderer's derived name ("Average: ID"). */
  label?: string;
  /** Anchor this axis at zero rather than at the data minimum. */
  start_at_zero?: boolean;
  /** Builder toggled the axis off — keeps its config while hiding the series. */
  show?: boolean;
}

export interface BarChartDataConfig {
  xAxis: {
    column_id: string;
    sortBy: 'xAxis' | 'yAxis';
    orderBy?: 'default' | 'asc' | 'desc';
    includeEmptyRecords?: boolean;
    includeOthers?: boolean;
    categoryLimit?: number;
    /** Category-axis caption. Absent = no caption. */
    legend_title?: string;
  };
  yAxis: {
    startAtZero: boolean;
    fields: XYChartYAxisField[];
    groupBy?: string;
    /** Left-axis caption. Absent = no caption (not a derived fallback). */
    label?: string;
  };
}

export interface BarChartAppearanceConfig {
  size: 'small' | 'medium' | 'large';
  /** Bar direction. Absent = vertical. */
  orientation?: 'vertical' | 'horizontal';
  showCountInLegend: boolean;
  showValueInChart: boolean;
  legendPosition: 'top' | 'right' | 'bottom' | 'left' | 'none';
  colorSchema:
    | 'default'
    | 'classic'
    | 'vibrant'
    | 'pastel'
    | 'earth'
    | 'monoBlue'
    | 'custom';
}

export interface BarChartConfig extends BaseChartConfig {
  chartType: ChartTypes.BAR;
  dataSource?: WidgetDataSourceTypes;
  data: BarChartDataConfig;
  permissions: ChartPermissionConfig;
  appearance: BarChartAppearanceConfig;
}

export interface LineChartAppearanceConfig {
  size: 'small' | 'medium' | 'large';
  smoothLines: boolean;
  plotDataPoints: boolean;
  showCountInLegend: boolean;
  showValueInChart: boolean;
  legendPosition: 'top' | 'right' | 'bottom' | 'left' | 'none';
  colorSchema:
    | 'default'
    | 'classic'
    | 'vibrant'
    | 'pastel'
    | 'earth'
    | 'monoBlue'
    | 'custom';
}

export interface LineChartConfig extends BaseChartConfig {
  chartType: ChartTypes.LINE;
  data: BarChartDataConfig;
  permissions: ChartPermissionConfig;
  dataSource?: WidgetDataSourceTypes;
  appearance: LineChartAppearanceConfig;
}

export interface ScatterPlotAppearanceConfig {
  size: 'small' | 'medium' | 'large';
  showCountInLegend: boolean;
  showValueInChart: boolean;
  legendPosition: 'top' | 'right' | 'bottom' | 'left' | 'none';
  colorSchema:
    | 'default'
    | 'classic'
    | 'vibrant'
    | 'pastel'
    | 'earth'
    | 'monoBlue'
    | 'custom';
}

export interface ScatterPlotConfig extends BaseChartConfig {
  chartType: ChartTypes.SCATTER;
  dataSource?: WidgetDataSourceTypes;
  data: BarChartDataConfig;
  permissions: ChartPermissionConfig;
  appearance: ScatterPlotAppearanceConfig;
}

/**
 * Flat treemap — tile per category, area ∝ value. Same data shape as the
 * circular charts (category + count/summary value), so it shares their
 * query pipeline; tiles wear a single-hue ramp, so no legend/percentage knobs.
 */
export interface TreemapChartAppearanceConfig {
  size: 'small' | 'medium' | 'large';
  showValueInChart: boolean;
  colorSchema:
    | 'default'
    | 'classic'
    | 'vibrant'
    | 'pastel'
    | 'earth'
    | 'monoBlue'
    | 'custom';
}

export interface TreemapChartConfig extends BaseChartConfig {
  chartType: ChartTypes.TREEMAP;
  dataSource?: WidgetDataSourceTypes;
  data: PieChartDataConfig;
  permissions: ChartPermissionConfig;
  appearance: TreemapChartAppearanceConfig;
}

/**
 * Which records a funnel stage counts:
 * - `current`: records whose stage field holds this stage now.
 * - `reached`: records at this stage or any later one
 */
export type FunnelPopulation = 'current' | 'reached';

/** A funnel saved without a population counts `reached`: only then are the ratios between stages conversions. */
export const DEFAULT_FUNNEL_POPULATION: FunnelPopulation = 'reached';

/** The population a funnel's data block counts — the one place the default is applied. */
export function funnelPopulationOf(data?: {
  population?: FunnelPopulation | null;
}): FunnelPopulation {
  return data?.population ?? DEFAULT_FUNNEL_POPULATION;
}

export interface FunnelChartDataConfig {
  /**
   * Stages are the options of this SingleSelect field, in the field's option
   * order. Records with an empty stage are in no stage, so they aren't counted.
   */
  category: {
    column_id: string;
    /**
     * Option titles left out of the funnel, e.g. "Lost". By title, like pie's
     * `customColorSchema` labels: a renamed option is no longer excluded.
     */
    excludedStages?: string[];
  };
  value:
    | {
        type: 'count';
      }
    | {
        type: 'summary';
        column_id: string;
        /** Sum only: conversion between stages needs an additive value. */
        aggregation: NumericalAggregations.Sum;
      };
  /** Absent = `reached`. */
  population?: FunnelPopulation;
}

export interface FunnelChartAppearanceConfig {
  size: 'small' | 'medium' | 'large';
  showValueInChart: boolean;
  showConversionInChart: boolean;
  colorSchema:
    | 'default'
    | 'classic'
    | 'vibrant'
    | 'pastel'
    | 'earth'
    | 'monoBlue'
    | 'custom';
}

export interface FunnelChartConfig extends BaseChartConfig {
  chartType: ChartTypes.FUNNEL;
  dataSource?: WidgetDataSourceTypes;
  data: FunnelChartDataConfig;
  permissions: ChartPermissionConfig;
  appearance: FunnelChartAppearanceConfig;
}

export type ChartWidgetConfig<T extends ChartTypes = ChartTypes> =
  T extends ChartTypes.PIE
    ? PieChartConfig
    : T extends ChartTypes.DONUT
    ? DonutChartConfig
    : T extends ChartTypes.BAR
    ? BarChartConfig
    : T extends ChartTypes.LINE
    ? LineChartConfig
    : T extends ChartTypes.SCATTER
    ? ScatterPlotConfig
    : T extends ChartTypes.TREEMAP
    ? TreemapChartConfig
    : T extends ChartTypes.FUNNEL
    ? FunnelChartConfig
    : never;

// ────────────────────────────────────────────────────────────────────────────
// Funnel stages — shared so the API response and every renderer agree on what
// "unknown", "reached" and "conversion" mean.
// ────────────────────────────────────────────────────────────────────────────

/** One stage's aggregate from the query. Stages with no records have no row. */
export interface FunnelStageAggregate {
  stage: string;
  /** Null when the stage's records had no value to aggregate. */
  value: number | null;
  count: number;
}

export interface FunnelStage {
  name: string;
  /**
   * Null = unknown: the stage has records but none holds a value to sum. A
   * stage with no records is 0.
   */
  value: number | null;
  /** Records this stage's value covers, per the population. */
  count: number;
  /** value ÷ the previous stage's value. Null for the first stage, a `current` funnel, an unknown either side, or a previous of 0 or less. */
  conversion_from_previous: number | null;
  /** The stage option's colour, as the SingleSelect field shows it. Set by the widget data API. */
  color?: string | null;
}

/** A funnel's stages are a SingleSelect's options — no other field can be its stage field. */
export function isFunnelStageColumn(column: { uidt?: string | null }) {
  return column.uidt === UITypes.SingleSelect;
}

/** A SingleSelect with at least one option — one a funnel can draw stages from. */
export function hasFunnelStages(column: {
  uidt?: string | null;
  colOptions?: unknown;
}) {
  return (
    isFunnelStageColumn(column) &&
    ((column.colOptions as { options?: unknown[] } | undefined)?.options
      ?.length ?? 0) > 0
  );
}

/** The stage field a new funnel defaults to: the first SingleSelect with options, else the first SingleSelect. */
export function defaultFunnelStageColumn<
  T extends { uidt?: string | null; colOptions?: unknown }
>(columns: T[] = []): T | undefined {
  return columns.find(hasFunnelStages) ?? columns.find(isFunnelStageColumn);
}

function funnelRatio(value: number | null, base: number | null) {
  // A ratio against a zero or negative base has no meaning as a conversion
  if (value === null || base === null || base <= 0) return null;

  return value / base;
}

/**
 * Index aggregates by the stage they belong to. Exact title first; else a
 * case-insensitive match — MySQL and MSSQL group with case-insensitive
 * collations, so a row can come back spelled differently from its option.
 */
function aggregatesByStage(
  stages: string[],
  aggregates: FunnelStageAggregate[]
): Map<string, FunnelStageAggregate> {
  const byStage = new Map<string, FunnelStageAggregate>();
  const unmatched: FunnelStageAggregate[] = [];
  const titles = new Set(stages);

  for (const agg of aggregates) {
    if (titles.has(agg.stage)) byStage.set(agg.stage, agg);
    else unmatched.push(agg);
  }

  for (const agg of unmatched) {
    const stage = stages.find(
      (title) =>
        !byStage.has(title) &&
        title.toLowerCase() === `${agg.stage ?? ''}`.toLowerCase()
    );
    if (stage) byStage.set(stage, agg);
  }

  return byStage;
}

/**
 * Order the aggregates into `stages` (the funnel order), count a stage with no
 * records as 0, accumulate for `reached`, and add the conversions. An aggregate for
 * a title not in `stages` is ignored.
 */
export function buildFunnelStages(
  stages: string[],
  aggregates: FunnelStageAggregate[],
  population: FunnelPopulation
): FunnelStage[] {
  const byStage = aggregatesByStage(stages, aggregates);

  const current = stages.map((stage) => ({
    name: stage,
    // No row = no records, which is a real 0; a row with a null value stays unknown
    value: byStage.has(stage) ? byStage.get(stage)!.value : 0,
    count: byStage.get(stage)?.count ?? 0,
  }));

  let values = current;

  if (population === 'reached') {
    // Walk from the last stage: each stage adds everything past it. Unknowns
    // add nothing, and a stage stays unknown only if nothing from it on is known.
    let runningValue: number | null = null;
    let runningCount = 0;

    values = current
      .slice()
      .reverse()
      .map((stage) => {
        if (stage.value !== null)
          runningValue = (runningValue ?? 0) + stage.value;
        runningCount += stage.count;

        return { ...stage, value: runningValue, count: runningCount };
      })
      .reverse();
  }

  // In `current` the ratio between stages is not a conversion, so none is returned
  return values.map((stage, index) => ({
    ...stage,
    conversion_from_previous:
      index === 0 || population !== 'reached'
        ? null
        : funnelRatio(stage.value, values[index - 1].value),
  }));
}

// ────────────────────────────────────────────────────────────────────────────
// Y-axis field helpers — shared so the pane and the renderer read `fields` the
// same way. Absent keys fall back to the pre-secondary-axis behaviour.
// ────────────────────────────────────────────────────────────────────────────

/** A series entry plots against the right-hand axis. */
export function isRightYAxisField(field: XYChartYAxisField): boolean {
  return field.axis === 'right';
}

/**
 * The right-hand entry the builder EDITS — hidden or not. Renderers want
 * `findPlottedRightYAxisField`; a hidden entry here has no axis to plot on.
 */
export function findRightYAxisField(
  fields: XYChartYAxisField[] | undefined
): XYChartYAxisField | undefined {
  return (fields ?? []).find(isRightYAxisField);
}

/** The entry driving the secondary axis. Only one exists, so further right entries share it. */
export function findPlottedRightYAxisField(
  fields: XYChartYAxisField[] | undefined
): XYChartYAxisField | undefined {
  return (fields ?? []).find(
    (field) => isRightYAxisField(field) && isXYChartFieldPlotted(field)
  );
}

/** Entries plotting against the left-hand axis — the default for untagged ones. */
export function leftYAxisFields(
  fields: XYChartYAxisField[] | undefined
): XYChartYAxisField[] {
  return (fields ?? []).filter((field) => !isRightYAxisField(field));
}

/** `show` is meaningful only on a right-hand entry — left ones have no toggle. */
export function isXYChartFieldPlotted(field: XYChartYAxisField): boolean {
  return !isRightYAxisField(field) || field.show !== false;
}

/** The right-hand axis is configured AND switched on. */
export function hasVisibleRightYAxis(
  fields: XYChartYAxisField[] | undefined
): boolean {
  return !!findPlottedRightYAxisField(fields);
}

/**
 * Mark type for one series. Left-hand entries always follow the widget's own
 * `chartType`; only a right-hand entry may differ, which is what lets a line
 * ride over bars.
 */
export function xyChartSeriesType(
  field: XYChartYAxisField,
  chartType: ChartTypes
): ChartTypes {
  if (!isRightYAxisField(field) || !field.series_type) return chartType;

  return field.series_type;
}
