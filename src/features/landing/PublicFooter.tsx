import {Link} from 'react-router-dom'
import {Brand} from '../../app/Shell'

export function PublicFooter(){
 return <footer className="public-footer"><Brand/><p>Considered tools for independent work.</p><div><Link to="/help">Help</Link><Link to="/privacy">Privacy &amp; local data</Link></div></footer>
}
