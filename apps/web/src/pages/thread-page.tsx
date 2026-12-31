import { useParams } from 'react-router'
import { ComposerProvider } from '@/features/chat/composer-provider'
import { isLocalDraftID } from '@/features/threads/local-drafts'
import { ChatPage } from '@/pages/chat-page'
import { LocalDraftPage } from '@/pages/local-draft-page'

/** Route entry for a hub thread or a browser-local draft. */
export function ThreadPage() {
  const { threadId } = useParams<{ threadId: string }>()
  return (
    <ComposerProvider>
      {isLocalDraftID(threadId) ? <LocalDraftPage /> : <ChatPage />}
    </ComposerProvider>
  )
}
