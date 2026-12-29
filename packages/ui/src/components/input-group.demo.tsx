import { MagnifyingGlassIcon } from '@phosphor-icons/react'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from './input-group'

export default function InputGroupDemo() {
  return (
    <div className="grid gap-3">
      <InputGroup>
        <InputGroupAddon>
          <MagnifyingGlassIcon />
        </InputGroupAddon>
        <InputGroupInput placeholder="Search threads..." aria-label="Search threads" />
        <InputGroupAddon align="inline-end">
          <InputGroupButton variant="outline" size="xs">
            Search
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText>https://</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput defaultValue="hub.example.com" aria-label="Hub URL" />
        <InputGroupAddon align="inline-end">
          <InputGroupText>/threads</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </div>
  )
}
