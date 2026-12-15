import type { NcRequest } from '~/interface/config';

export interface RecordField {
  [key: string]: any;
}

export interface DataRecord {
  id?: string | number;
  id_fields?: RecordField;
  fields: RecordField;
}

export interface DataRecordId {
  id: string | number;
}

export interface DataRecordWithDeleted extends DataRecordId {
  deleted: boolean;
}

export interface DataListResponse {
  records?: DataRecord[];
  record?: DataRecord | null;
  next?: string;
  prev?: string;
  nestedNext?: string;
  nestedPrev?: string;
}

export interface DataInsertRequest {
  fields: RecordField;
}

export interface DataUpdateRequest {
  id: string | number;
  fields: RecordField;
  /** Write only if the record still holds these values; 409 otherwise. */
  expected?: RecordField;
}

export interface DataDeleteRequest {
  id: string | number;
  /** Delete only if the record still holds these values; 409 otherwise. */
  expected?: RecordField;
}

export interface DataListParams {
  baseId?: string;
  modelId: string;
  query: any;
  viewId?: string;
  ignorePagination?: boolean;
  req: NcRequest;
  // Reject a link filter its linked display field can't match (a non-date on a
  // Date display value) instead of returning no rows. Not settable over HTTP.
  strictLinkFilters?: boolean;
}

export interface DataInsertParams {
  baseId?: string;
  viewId?: string;
  modelId: string;
  body: DataInsertRequest | DataInsertRequest[];
  cookie: any;
  maxPayloadOverride?: number;
  /** Report the inserted ids with a warning instead of failing when the read-back fails. */
  tolerateReadbackFailure?: boolean;
  /** A retry with the same key returns the saved result instead of writing again. */
  idempotencyKey?: string;
  /**
   * Field titles the caller keeps from the read-back. Only these (and the
   * primary key) are read; unset reads every field.
   */
  returnFields?: string[];
}

export interface DataUpdateParams {
  baseId?: string;
  modelId: string;
  viewId?: string;
  body: DataUpdateRequest | DataUpdateRequest[];
  cookie: any;
  maxPayloadOverride?: number;
  /** A retry with the same key returns the saved result instead of writing again. */
  idempotencyKey?: string;
  /**
   * Field titles the caller keeps from the read-back. Only these (and the
   * primary key) are read; unset reads every field.
   */
  returnFields?: string[];
}

export interface DataDeleteParams {
  baseId?: string;
  modelId: string;
  viewId?: string;
  cookie: any;
  body?: DataDeleteRequest | DataDeleteRequest[];
  queryRecords?: string | string[];
  maxPayloadOverride?: number;
  /** A retry with the same key returns the saved result instead of writing again. */
  idempotencyKey?: string;
}

export interface NestedDataListParams {
  modelId: string;
  rowId: string;
  query: any;
  viewId: string;
  columnId: string;
  req: NcRequest;
}

export interface DataReadParams {
  modelId: string;
  rowId: string;
  query: any;
  viewId?: string;
  req: NcRequest;
}

export interface DataUpsertRecordRequest {
  fields: RecordField;
}

export interface DataUpsertRequest {
  fieldsToMergeOn: string[];
  records: DataUpsertRecordRequest | DataUpsertRecordRequest[];
}

export interface DataUpsertRecordResponse extends DataRecord {
  status: 'inserted' | 'updated';
}

export interface DataUpsertParams {
  baseId?: string;
  modelId: string;
  body: DataUpsertRequest;
  cookie: any;
  maxPayloadOverride?: number;
  /** A retry with the same key returns the saved result instead of writing again. */
  idempotencyKey?: string;
}
