// One native entry. All session/transport state is owned by the controller.
import React from 'react';
import {useNativeChatController} from '../features/chat/useNativeChatController';
import NativeChatSurface from '../features/chat/NativeChatSurface';
import {useNativeMemberActivity} from '../storage/memberActivityCache';
export default function App(){
 const ui=useNativeChatController();
 useNativeMemberActivity(ui.session?.token||'');
 return <NativeChatSurface ui={ui}/>;
}
