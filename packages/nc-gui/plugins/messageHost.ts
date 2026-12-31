export default defineNuxtPlugin((nuxtApp) => {
  setMessageAppContext(nuxtApp.vueApp._context)
})
