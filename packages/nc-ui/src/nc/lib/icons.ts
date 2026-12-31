import type { Component } from 'vue'

export type IconMapKey = string

/** Icons by name. The app adds its own set at start-up. */
export const iconMap: Record<string, Component> = {}

export const registerIcons = (icons: Record<string, Component>) => {
  Object.assign(iconMap, icons)
}
