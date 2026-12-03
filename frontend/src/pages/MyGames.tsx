// uses react-router (open source)

import { Link } from 'react-router'

function MyGames() {
  return (
    <div className="my-games">
      <h1>My Games</h1>
      <Link to="/create" className="button-link">
        Create New Game
      </Link>
      <ul>
        <li>
          <Link to="/games/1" className="button-link secondary">
            Example game
          </Link>
        </li>
      </ul>
    </div>
  )
}

export default MyGames
