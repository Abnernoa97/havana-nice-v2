import {usePwaChatController} from '../features/chat/usePwaChatController';
import PwaChatSurface from '../features/chat/PwaChatSurface';
import {usePwaMemberActivity} from '../services/member-activity-cache';
export default function App(){
 const ui=usePwaChatController();
 usePwaMemberActivity(ui.session?.token||'');
 return <PwaChatSurface ui={ui}/>;
}
