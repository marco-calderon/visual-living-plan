import { projectName } from './planProject'

/** The colors a project can have. client/dashboard/projectLook.css draws them. */
export const PROJECT_COLORS = { gray: 'Gray', red: 'Red', orange: 'Orange', green: 'Green', blue: 'Blue', purple: 'Purple', pink: 'Pink' } as const

/**
 * The icons a project can have, by their Lucide names, with the names people see and search. An icon
 * that leaves this list turns into the folder for the projects that have it.
 */
export const PROJECT_ICON_GROUPS = [
  {
    name: 'General',
    icons: {
      folder: 'Folder',
      briefcase: 'Briefcase',
      rocket: 'Rocket',
      flag: 'Flag',
      star: 'Star',
      lightbulb: 'Lightbulb',
      layers: 'Layers',
      target: 'Target',
      bookmark: 'Bookmark',
      tag: 'Tag',
      calendar: 'Calendar',
      clock: 'Clock',
      bell: 'Bell',
      inbox: 'Inbox',
    },
  },
  {
    name: 'Code',
    icons: {
      code: 'Code',
      terminal: 'Terminal',
      globe: 'Globe',
      smartphone: 'Smartphone',
      monitor: 'Monitor',
      database: 'Database',
      server: 'Server',
      cloud: 'Cloud',
      bot: 'Robot',
      cpu: 'Processor',
      'git-branch': 'Branch',
      bug: 'Bug',
      package: 'Package',
      puzzle: 'Puzzle',
    },
  },
  {
    name: 'Tools and science',
    icons: {
      wrench: 'Wrench',
      hammer: 'Hammer',
      cog: 'Gear',
      key: 'Key',
      lock: 'Lock',
      shield: 'Shield',
      zap: 'Lightning',
      'flask-conical': 'Flask',
      microscope: 'Microscope',
      atom: 'Atom',
      telescope: 'Telescope',
      ruler: 'Ruler',
      magnet: 'Magnet',
      battery: 'Battery',
    },
  },
  {
    name: 'Business',
    icons: {
      'chart-column': 'Bar chart',
      'chart-pie': 'Pie chart',
      'trending-up': 'Rising line',
      wallet: 'Wallet',
      'credit-card': 'Credit card',
      'piggy-bank': 'Piggy bank',
      banknote: 'Banknote',
      receipt: 'Receipt',
      store: 'Store',
      'shopping-cart': 'Shopping cart',
      'shopping-bag': 'Shopping bag',
      'building-2': 'Building',
      handshake: 'Handshake',
      truck: 'Truck',
    },
  },
  {
    name: 'Art and media',
    icons: {
      pencil: 'Pencil',
      palette: 'Palette',
      brush: 'Brush',
      camera: 'Camera',
      image: 'Image',
      music: 'Music',
      headphones: 'Headphones',
      mic: 'Microphone',
      video: 'Video',
      film: 'Film',
      clapperboard: 'Clapperboard',
      tv: 'TV',
      'gamepad-2': 'Game controller',
      newspaper: 'Newspaper',
    },
  },
  {
    name: 'People and learning',
    icons: {
      'book-open': 'Book',
      library: 'Library',
      'graduation-cap': 'Graduation cap',
      school: 'School',
      languages: 'Languages',
      calculator: 'Calculator',
      mail: 'Mail',
      'message-circle': 'Message',
      phone: 'Phone',
      megaphone: 'Megaphone',
      users: 'People',
      baby: 'Baby',
      heart: 'Heart',
      smile: 'Smile',
    },
  },
  {
    name: 'Home and food',
    icons: {
      house: 'Home',
      bed: 'Bed',
      sofa: 'Sofa',
      lamp: 'Lamp',
      utensils: 'Knife and fork',
      coffee: 'Coffee',
      pizza: 'Pizza',
      apple: 'Apple',
      cake: 'Cake',
      wine: 'Wine',
      'chef-hat': 'Chef hat',
      gift: 'Gift',
      shirt: 'Shirt',
      'washing-machine': 'Washing machine',
    },
  },
  {
    name: 'Nature',
    icons: {
      sprout: 'Sprout',
      leaf: 'Leaf',
      'tree-pine': 'Tree',
      'flower-2': 'Flower',
      dog: 'Dog',
      cat: 'Cat',
      fish: 'Fish',
      bird: 'Bird',
      sun: 'Sun',
      moon: 'Moon',
      mountain: 'Mountain',
      waves: 'Waves',
      flame: 'Flame',
      snowflake: 'Snowflake',
    },
  },
  {
    name: 'Travel and sport',
    icons: {
      map: 'Map',
      plane: 'Plane',
      car: 'Car',
      bike: 'Bike',
      'train-front': 'Train',
      ship: 'Ship',
      compass: 'Compass',
      tent: 'Tent',
      luggage: 'Luggage',
      dumbbell: 'Dumbbell',
      trophy: 'Trophy',
      'heart-pulse': 'Heartbeat',
      volleyball: 'Volleyball',
      stethoscope: 'Stethoscope',
    },
  },
] as const

type Keys<T> = T extends unknown ? keyof T : never
export type ProjectColor = keyof typeof PROJECT_COLORS
export type ProjectIconName = Keys<(typeof PROJECT_ICON_GROUPS)[number]['icons']>
export type ProjectLook = { color: ProjectColor; icon: ProjectIconName }

/** The looks people chose, by project name in small letters. A project that is not here has the default. */
export type ProjectLooks = Record<string, ProjectLook>

export const DEFAULT_LOOK: ProjectLook = { color: 'gray', icon: 'folder' }

export type ProjectIconChoice = { icon: ProjectIconName; name: string; group: string }

export const PROJECT_ICONS: ProjectIconChoice[] = PROJECT_ICON_GROUPS.flatMap((group) =>
  Object.entries(group.icons).map(([icon, name]) => ({ icon: icon as ProjectIconName, name, group: group.name })),
)

const ICON_NAMES = new Set<string>(PROJECT_ICONS.map((choice) => choice.icon))

/** The icons whose name, group, or Lucide name has every typed word. */
export function findProjectIcons(typed: string): ProjectIconChoice[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  return PROJECT_ICONS.filter((choice) => {
    const text = `${choice.name} ${choice.group} ${choice.icon}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export const sameLook = (left: ProjectLook, right: ProjectLook) => left.color === right.color && left.icon === right.icon

/** The look in a request or in saved settings. Null when it is not one. */
export function readLook(value: unknown): ProjectLook | null {
  if (!value || typeof value !== 'object') return null
  const { color, icon } = value as Record<string, unknown>
  if (typeof color !== 'string' || !Object.hasOwn(PROJECT_COLORS, color)) return null
  return typeof icon === 'string' && ICON_NAMES.has(icon) ? { color: color as ProjectColor, icon: icon as ProjectIconName } : null
}

/** Saved looks, without anything that is not one. */
export function readLooks(value: unknown): ProjectLooks {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, saved]) => {
      const look = readLook(saved)
      return look ? [[key, look]] : []
    }),
  )
}

export function lookOf(looks: ProjectLooks | undefined, project: string): ProjectLook {
  const key = project.toLowerCase()
  return looks && Object.hasOwn(looks, key) ? looks[key]! : DEFAULT_LOOK
}

/** The looks after a project gets this one. The default is not saved. */
export function withLook(looks: ProjectLooks, project: string, look: ProjectLook): ProjectLooks {
  const key = project.toLowerCase()
  const others = Object.entries(looks).filter(([other]) => other !== key)
  return Object.fromEntries(sameLook(look, DEFAULT_LOOK) ? others : [...others, [key, look]])
}

/**
 * The looks after a project was renamed, merged, or removed (`name` null). A renamed project keeps
 * its look, or gets `look`. After a merge the other project keeps its own.
 */
export function looksRenamed(looks: ProjectLooks, project: string, name: string | null, merged: boolean, look?: ProjectLook): ProjectLooks {
  const moved = look ?? lookOf(looks, project)
  const rest = withLook(looks, project, DEFAULT_LOOK)
  return name === null || merged ? rest : withLook(rest, name, moved)
}

/** A request that changes only how a project looks. Null when the body is another request. */
export function lookChange(body: unknown): { project: string; look: ProjectLook } | { error: string } | null {
  if (!body || typeof body !== 'object' || !('look' in body) || 'name' in body) return null
  const project = 'project' in body && typeof body.project === 'string' ? projectName(body.project) : null
  if (!project) return { error: 'project must be the name of a project' }
  const look = readLook(body.look)
  return look ? { project, look } : { error: LOOK_ERROR }
}

export const LOOK_ERROR = 'look must have a color and an icon from the lists'

/** The look a request to create or rename a project also carries. Null when it has one that is wrong. */
export function lookBeside(body: unknown): ProjectLook | undefined | null {
  if (!body || typeof body !== 'object' || !('look' in body) || body.look === undefined) return undefined
  return readLook(body.look)
}
