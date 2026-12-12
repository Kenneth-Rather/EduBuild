//React hooks

import { useNavigate } from 'react-router'
import Button from './Button'

function AccountNotice({ message, email }: { message: string; email: string }) {
  const navigate = useNavigate()

  return (
    <div className="form-notice" role="alert">
      <p>{message}</p>
      <Button onClick={() => navigate('/register', { state: { email } })}>
        Go to registration
      </Button>
    </div>
  )
}

export default AccountNotice
