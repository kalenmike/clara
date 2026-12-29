import { KeyValue } from './key-value'

export default function KeyValueDemo() {
  return (
    <div className="max-w-md">
      <KeyValue label="Harness">OpenCode 2.1</KeyValue>
      <KeyValue label="Space">Studio</KeyValue>
      <KeyValue label="Project path" mono>
        ~/Projects/clara
      </KeyValue>
      <KeyValue label="Thread ID" mono>
        th_01JG8Y4W9K2M
      </KeyValue>
    </div>
  )
}
