import { useState } from 'react'
import { CentralAccessReview } from './CentralAccessReview'
import { App, Button, Popconfirm, Space, Table, Tabs, Tag, Typography } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@oa/shared/api/client'
import { errText, normalizeError } from '@oa/shared/api/errors'
import { PageHeader } from '../../components/layout/PageHeader'
import { DataCard } from '../../components/common/DataCard'
import { usePerm, usePermVersion } from '../../auth/usePerm'
import { useElevationFlow } from '../../auth/useElevationFlow'

interface Todo {
  id: number; taskId: string; bizType: string | null; title: string | null
  summary: string | null; applicantName: string | null; assigneeUserId: string
  state: string; createdAt: string
}
interface MyApplication {
  bizType: string; docNo: string; status: string; title: string
  summary: string | null; amount: number | null; days: number | null; createdAt: string
}

const TODO_KEY = 'workbench-todos'
const MINE_KEY = 'workbench-mine'
const CENTRAL_ACCESS = 'CENTRAL_ACCESS'

export default function WorkbenchPage() {
  const { message } = App.useApp()
  const qc = useQueryClient()
  const perm = usePerm()
  const permVersion = usePermVersion()
  const elevate = useElevationFlow()
  const [tab, setTab] = useState('todo')
  const [review, setReview] = useState<string>()

  const todos = useQuery({
    queryKey: [TODO_KEY, permVersion],
    queryFn: async () => (await apiClient.get('/api/v1/flow/todos?limit=50')).data.data as Todo[],
  })
  const mine = useQuery({
    queryKey: [MINE_KEY, permVersion],
    queryFn: async () => (await apiClient.get('/api/v1/flow/todos/mine?limit=50')).data.data as MyApplication[],
    enabled: tab === 'mine',
  })

  const complete = useMutation({
    mutationFn: async (v: { taskId: string; outcome: 'APPROVE' | 'REJECT' }) =>
      apiClient.post(`/api/v1/flow/todos/${v.taskId}/complete`, { outcome: v.outcome }),
    onSuccess: () => {
      // 「已受理」而不是「已完成」：办理是同步的，但业务落地经事件链路最终一致。
      // 家族的诚实文案纪律：202 语义一律说"已受理"。
      message.success('已办理')
      setReview(undefined)
      qc.invalidateQueries({ queryKey: [TODO_KEY] })
      qc.invalidateQueries({ queryKey: [MINE_KEY] })
    },
    onError: (e) => {
      const n = normalizeError(e)
      if (n.kind === 'needElevation') { void elevate.request(n); return }
      message.error(n.text)
    },
  })

  const todoCols: ColumnsType<Todo> = [
    { title: '标题', dataIndex: 'title', width: 210, className: 'workbench-description' },
    { title: '类型', dataIndex: 'bizType', width: 110, render: (v: string) => <Tag>{v ?? '-'}</Tag> },
    { title: '申请人', dataIndex: 'applicantName', width: 120, render: (v) => v ?? '-' },
    { title: '摘要', dataIndex: 'summary', className: 'workbench-description', render: (v) => v ?? '-' },
    {
      title: '提交时间（北京时间）', dataIndex: 'createdAt', width: 180,
      render: (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '-'),
    },
    {
      title: '操作', key: 'op', width: 160, fixed: 'right',
      render: (_, r) => r.bizType === CENTRAL_ACCESS ? <Button type="link" size="small" onClick={() => setReview(r.taskId)}>查看审批依据</Button> : (
        <Space>
          <Popconfirm title="确认同意这项申请？" description={r.title || r.taskId}
            okText="确认同意" cancelText="取消" okButtonProps={{ danger: false, disabled: complete.isPending }}
            onConfirm={() => complete.mutate({ taskId: r.taskId, outcome: 'APPROVE' })}>
            <Button type="link" size="small" disabled={complete.isPending}>同意</Button>
          </Popconfirm>
          <Popconfirm title="确认驳回这项申请？" description={r.title || r.taskId}
            okText="确认驳回" cancelText="取消" okButtonProps={{ danger: true, disabled: complete.isPending }}
            onConfirm={() => complete.mutate({ taskId: r.taskId, outcome: 'REJECT' })}>
            <Button type="link" size="small" danger disabled={complete.isPending}>驳回</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const mineCols: ColumnsType<MyApplication> = [
    { title: '单号', dataIndex: 'docNo', width: 200, render: (v) => <span className="mono">{v}</span> },
    { title: '类型', dataIndex: 'bizType', width: 110, render: (v: string) => <Tag>{v}</Tag> },
    { title: '标题', dataIndex: 'title', className: 'workbench-description' },
    {
      title: '金额（元）', dataIndex: 'amount', align: 'right', width: 110,
      render: v => v ?? '—',
    },
    {
      title: '天数', dataIndex: 'days', align: 'right', width: 80,
      render: v => v ?? '—',
    },
    {
      title: '状态', dataIndex: 'status', width: 100,
      render: (v: string) => (
        <Tag color={v === 'APPROVED' ? 'success' : v === 'REJECTED' ? 'error' : 'processing'}>{v}</Tag>
      ),
    },
    {
      title: '提交时间（北京时间）', dataIndex: 'createdAt', width: 180,
      render: (v: string) => (v ? new Date(v).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '-'),
    },
  ]

  return (
    <>
      <PageHeader
        title="工作台"
        description={
          <Space size={4}>
            <Typography.Text type="secondary">
              {todos.isError ? '待办读取失败' : todos.isPending ? '正在读取待办…' : `已加载 ${todos.data.length} 条待办（最多 50 条）`}
            </Typography.Text>
            {perm.delegators.length > 0 && <Tag color="blue">含代理待办</Tag>}
          </Space>
        }
      />
      <Tabs
        className="approval-queues"
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'todo', label: '我的待办',
            children: (
              <DataCard query={todos} data={todos.data} emptyText="暂无待办">
                {(rows) => (
                  <Table rowKey="taskId" columns={todoCols} dataSource={rows}
                    pagination={{ pageSize: 10 }} scroll={{ x: 1040 }} size="middle" />
                )}
              </DataCard>
            ),
          },
          {
            key: 'mine', label: '我发起的',
            children: (
              <DataCard query={mine} data={mine.data} emptyText="你还没有提交过单据">
                {(rows) => (
                  <Table rowKey="docNo" columns={mineCols} dataSource={rows}
                    pagination={{ pageSize: 10 }} scroll={{ x: 1010 }} size="middle" />
                )}
              </DataCard>
            ),
          },
        ]}
      />
      {review && <CentralAccessReview task={review} permissionVersion={permVersion} busy={complete.isPending} close={() => setReview(undefined)} complete={outcome => complete.mutate({ taskId: review, outcome })} />}
      {elevate.dialog}
    </>
  )
}
