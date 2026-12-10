export default defineNuxtPlugin(async (nuxtApp) => {
  if (!isEeUI) {
    const ncSocket = {
      id: () => null,
      onMessage: (..._args: any[]) => null,
      offMessage: (..._args: any[]) => null,
      emit: (..._args: any[]) => undefined,
      onReady:
        (..._args: any[]) =>
        () => {},
      onReconnect:
        (..._args: any[]) =>
        () => {},
      on:
        (..._args: any[]) =>
        () => {},
      connectPublicView: (..._args: any[]) => undefined,
      disconnectPublicView: () => undefined,
    }
    nuxtApp.provide('ncSocket', ncSocket)
  }
})
