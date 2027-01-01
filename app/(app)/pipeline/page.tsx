import { auth } from '@/lib/auth'
import { db } from '@/db'
import { pipelineStages } from '@/db/schema'
import { asc } from 'drizzle-orm'
import KanbanBoard from '@/components/pipeline/KanbanBoard'

export default async function PipelinePage() {
  const session = await auth()
  const stages = await db.query.pipelineStages.findMany({
    orderBy: [asc(pipelineStages.position)],
  }).catch(() => [])

  return (
    <div className="flex flex-col h-full">
      <KanbanBoard stages={stages} user={session!.user} />
    </div>
  )
}
