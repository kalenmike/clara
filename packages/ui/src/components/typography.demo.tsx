import {
  Blockquote,
  CodeBlock,
  Del,
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  Em,
  Heading,
  InlineCode,
  Kbd,
  List,
  ListItem,
  Mark,
  Strong,
  Text,
  TextLink,
} from './typography'

export default function TypographyDemo() {
  return (
    <div className="grid gap-6">
      <div className="space-y-2">
        <Heading level={1}>Page title</Heading>
        <Heading level={2}>Section title</Heading>
        <Heading level={3}>Subsection title</Heading>
        <Heading level={4}>Group title</Heading>
        <Heading level={5}>Field group</Heading>
        <Heading level={6}>Overline heading</Heading>
      </div>

      <div className="space-y-2">
        <Text>Default body copy for controls and descriptions.</Text>
        <Text size="base">Reading copy for longer prose.</Text>
        <Text tone="muted">Secondary supporting copy.</Text>
        <Text size="xs" tone="muted">
          Caption and timestamp text.
        </Text>
        <Text size="tiny" tone="muted" font="mono">
          path/to/metadata.json
        </Text>
        <Text size="micro" tone="muted" weight="semibold" overline>
          Overline label
        </Text>
        <Text size="nano" tone="muted" weight="medium">
          9px marker
        </Text>
      </div>

      <Text as="span">
        <Strong>Strong</Strong>, <Em>emphasis</Em>, <Mark>highlighted</Mark>, <Del>removed</Del>,{' '}
        <InlineCode>inline code</InlineCode>, and <Kbd>⌘ K</Kbd>.
      </Text>

      <Text>
        Read the <TextLink href="#typography">shared typography contract</TextLink> or the{' '}
        <TextLink href="#typography" variant="quiet">
          quiet link
        </TextLink>
        .
      </Text>

      <div className="grid gap-3 md:grid-cols-2">
        <List>
          <ListItem>Unordered item</ListItem>
          <ListItem>Second item</ListItem>
        </List>
        <List ordered>
          <ListItem>First step</ListItem>
          <ListItem>Second step</ListItem>
        </List>
      </div>

      <Blockquote>“A quoted note stays quiet and sits beside the conversation.”</Blockquote>

      <CodeBlock label="typescript">
        {'const ready = await waitForThread(threadId)\nconsole.log(ready)'}
      </CodeBlock>

      <DescriptionList className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        <DescriptionTerm className="text-muted-foreground">Thread</DescriptionTerm>
        <DescriptionDetails>Release checklist</DescriptionDetails>
        <DescriptionTerm className="text-muted-foreground">Space</DescriptionTerm>
        <DescriptionDetails>Clara</DescriptionDetails>
      </DescriptionList>
    </div>
  )
}
