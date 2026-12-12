import type { AttachmentType } from 'nocodb-sdk'
import { getI18n } from '~/plugins/a.i18n'
import { isImage } from '~/utils/fileUtils'

/**
 * A file known not to be an image (a PDF, a video), so it has no image to preview. A file of
 * unknown type (no mime type, `application/octet-stream`) or named like an image keeps its preview.
 */
const isKnownNonImage = (item: Record<string, any>) => {
  const mimetype = item?.mimetype || item?.type
  if (typeof mimetype !== 'string' || !mimetype || mimetype === 'application/octet-stream') return false
  return !mimetype.startsWith('image/') && !isImage(item?.title ?? '')
}

const useAttachment = () => {
  const { appInfo } = useGlobal()

  const { $api } = useNuxtApp()

  // `useAttachment` is used inside normal function of canvas table so we have to use `getI18n().global` instead of `useI18n`
  const { t } = getI18n().global

  const joinSiteUrl = (path: string) => {
    // Resolve ncSiteUrl against the page origin first so a relative value
    // like '/' (production default) becomes an absolute base URL.
    return resolveSiteUrl(appInfo.value.ncSiteUrl, path)
  }

  const getPossibleAttachmentSrc = (item: Record<string, any>, thumbnail?: 'card_cover' | 'tiny' | 'small') => {
    const res: string[] = []

    if (thumbnail && item?.thumbnails && item.thumbnails[thumbnail]) {
      res.push(getPossibleAttachmentSrc(item.thumbnails[thumbnail])[0])
    } else if (thumbnail && isKnownNonImage(item)) {
      // Thumbnails are only generated for images, and every source below is the full file
      // (a PDF, a video), which a preview would download only to fail decoding it as an image.
      // Return none so the caller shows the file type icon straight away.
      return res
    }
    if (item?.data) res.push(item.data)
    if (item?.file) res.push(window.URL.createObjectURL(item.file))
    if (item?.signedPath) res.push(joinSiteUrl(encodeURI(item.signedPath)))
    if (item?.signedUrl) res.push(item.signedUrl)
    if (item?.path) res.push(joinSiteUrl(encodeURI(item.path)))
    if (item?.url) res.push(item.url)
    return res
  }

  const getAttachmentSrc = async (item: Record<string, any>) => {
    if (item?.data) {
      return item.data
    }
    const sources = getPossibleAttachmentSrc(item)
    for (const source of sources) {
      try {
        // test if the source is accessible or not
        const res = await fetch(source, { method: 'HEAD', mode: 'no-cors' })
        if (res.ok) {
          return source
        }
      } catch {}
    }
    // if no source can be fetched, it could be probably blocked by CORS
    // return signed url / original url / built url anyway
    // which we can extract from the sources array since it's ordered based on priority
    return sources[0]
  }

  const openAttachment = async (item: Record<string, any>) => {
    openLink(await getAttachmentSrc(item))
  }

  async function batchUploadFiles(files: FileList | File[], path: string) {
    if (!files.length) return []

    const chunkSize = 10

    // Copy — the chunking below splices this array, and mutating the caller's
    // array empties it out from under any post-upload bookkeeping.
    const fileArray: File[] = ncIsArray(files) ? [...files] : Array.from(files)

    const uploadedFiles: AttachmentType[] = []

    try {
      while (fileArray.length) {
        const chunk = fileArray.splice(0, chunkSize)

        const uploadedFilesChunk = await $api.storage.upload(
          {
            path,
          },
          {
            files: chunk,
          },
        )

        uploadedFiles.push(...uploadedFilesChunk)
      }

      return uploadedFiles
    } catch (e: any) {
      message.error((await extractSdkResponseErrorMsg(e)) || t('msg.error.internalError'))

      return []
    }
  }

  return {
    getAttachmentSrc,
    getPossibleAttachmentSrc,
    openAttachment,
    batchUploadFiles,
  }
}

export default useAttachment
