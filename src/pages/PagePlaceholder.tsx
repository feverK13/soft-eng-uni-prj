import { Badge, Card, CardBody, CardHeader, CardTitle } from '../components/ui'

type Props = {
  title: string
  items: string[]
}
//сторінка заглушка - для тестування
export function PagePlaceholder({ title, items }: Props) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <Badge tone="outline">у розробці</Badge>
      </CardHeader>
      <CardBody>
        <ul className="placeholder-list">
          {items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}
