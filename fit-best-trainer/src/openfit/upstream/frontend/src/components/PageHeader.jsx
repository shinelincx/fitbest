import { Link } from 'react-router-dom'
import Icon from './Icon.jsx'

export default function PageHeader({ title, subtitle, back, backLabel, action }) {
  return <header className="fitbest-subpage-header">
    {back && <Link className="fitbest-training-back" data-back={back} to={back}>
      <Icon name="chevronLeft" />{backLabel}
    </Link>}
    <div className="hdr">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="sub">{subtitle}</p>}
      </div>
      {action && <div className="hdr-actions">{action}</div>}
    </div>
  </header>
}
