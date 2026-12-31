export interface UploadFile<T = any> {
  uid: string
  name: string
  size?: number
  type?: string
  lastModified?: number
  status?: 'uploading' | 'done' | 'error' | 'removed'
  percent?: number
  originFileObj?: File
  response?: T
  [key: string]: any
}

export interface UploadChangeParam<T extends UploadFile = UploadFile> {
  file: T
  fileList: T[]
}

/** Return it from `beforeUpload` to leave the file out of the list */
export const UPLOAD_IGNORE = Symbol('upload-ignore')

/** Whether the file matches an `accept` list such as `.csv,image/*` */
export const isFileAccepted = (file: Pick<File, 'name' | 'type'>, accept?: string) => {
  const rules = (accept ?? '')
    .split(',')
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean)
  if (!rules.length) return true

  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()

  return rules.some((rule) => {
    if (rule === '*' || rule === '*/*') return true
    if (rule.startsWith('.')) return name.endsWith(rule) || (rule === '.jpg' && name.endsWith('.jpeg'))
    if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1))
    return type === rule
  })
}
