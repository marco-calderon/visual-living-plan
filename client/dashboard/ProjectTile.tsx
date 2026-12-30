import { createContext, useContext } from 'react'
import { FolderMinus } from 'lucide-react'
import { lookOf, type ProjectLook, type ProjectLooks } from '../../src/projectLook.ts'
import { PROJECT_ICON_PARTS } from './projectIcons.ts'
import './projectLook.css'

/** The looks people chose for their projects. The dashboard sets it. */
export const ProjectLooksContext = createContext<ProjectLooks>({})

/** A project's icon on a tile in its color. An empty name is "No project". `look` shows one that is not saved. */
export function ProjectTile({ project, look }: { project: string; look?: ProjectLook }) {
  const looks = useContext(ProjectLooksContext)
  const { color, icon } = look ?? lookOf(looks, project)
  const Icon = project || look ? PROJECT_ICON_PARTS[icon] : FolderMinus
  return (
    <span className="project-tile" data-color={project || look ? color : 'none'} aria-hidden="true">
      <Icon />
    </span>
  )
}
