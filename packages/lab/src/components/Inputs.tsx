import type { StepArtifact, StepInput } from '../types'
import { Heading, InlineCode, List, ListItem, Strong, Text } from '@clara/ui/components/typography'
import { JsonView } from './Json'

export function InputList({
  inputs,
  artifacts = [],
  empty = 'No inputs are declared.',
}: {
  inputs: StepInput[]
  artifacts?: StepArtifact[]
  empty?: string
}) {
  return (
    <div className="input-list">
      {inputs.length ? (
        inputs.map((input) => (
          <div className="input-item" key={`${input.label}:${input.path}`}>
            <div className="row-between">
              <Strong>{input.label}</Strong>
              <Text as="span" variant="inherit" tone="muted">
                <InlineCode>{input.path}</InlineCode>
                {input.name !== input.path ? ` · ${input.name}` : ''}
                {input.status ? ` · ${input.status}` : ''}
              </Text>
            </div>
            {input.result !== null && input.result !== undefined ? (
              <JsonView value={input.result} maxHeight={220} />
            ) : (
              <Text as="div" variant="inherit" tone="muted">
                No result recorded yet.
              </Text>
            )}
          </div>
        ))
      ) : (
        <Text as="div" variant="inherit" tone="muted">
          {empty}
        </Text>
      )}

      {artifacts.length ? (
        <>
          <Heading level={4}>Artifacts</Heading>
          <List className="input-artifacts">
            {artifacts.map((artifact) => (
              <ListItem key={`${artifact.label}:${artifact.path}`}>
                <Strong>{artifact.label}</Strong> <InlineCode>{artifact.path}</InlineCode>
                {artifact.exists === false ? (
                  <Text as="span" variant="inherit" tone="muted">
                    {' '}
                    · missing
                  </Text>
                ) : null}
              </ListItem>
            ))}
          </List>
        </>
      ) : null}
    </div>
  )
}
