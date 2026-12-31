import { describe, expect, it } from 'vitest'
import { normalizeProjectFilter } from '@/lib/project-filter'
import { visibleProjects } from './project-filter'

describe('normalizeProjectFilter', () => {
  it('treats a non-array as all projects', () => {
    expect(normalizeProjectFilter(undefined)).toBeNull()
    expect(normalizeProjectFilter('project_1')).toBeNull()
    expect(normalizeProjectFilter({ id: 'project_1' })).toBeNull()
  })

  it('drops empty, repeated, and non-string IDs but keeps order', () => {
    expect(normalizeProjectFilter(['b', '', 'a', 'b', 3, null, 'a'])).toEqual(['b', 'a'])
  })

  it('keeps an empty array distinct from all projects', () => {
    expect(normalizeProjectFilter([])).toEqual([])
  })
})

describe('visibleProjects', () => {
  const projects = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

  it('keeps every project when the filter is null', () => {
    expect(visibleProjects(projects, null)).toEqual(projects)
  })

  it('keeps only the filtered projects', () => {
    expect(visibleProjects(projects, ['c', 'a']).map((project) => project.id)).toEqual(['a', 'c'])
  })

  it('hides every project when the filter is empty', () => {
    expect(visibleProjects(projects, [])).toEqual([])
  })
})
