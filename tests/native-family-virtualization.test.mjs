import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Familia Android mounts a virtualized 3-column photo grid instead of all media at once',()=>{
 const f=read('apps/android/features/family/NativeFamily.tsx');
 assert.match(f,/<FlatList/);
 assert.match(f,/data=\{mediaLoading&&!ready\.length\?\[\]:ready\}/);
 assert.match(f,/keyExtractor=\{item=>item.id\}/);
 assert.match(f,/numColumns=\{3\}/);
 assert.match(f,/initialNumToRender=\{12\}/);
 assert.match(f,/maxToRenderPerBatch=\{9\}/);
 assert.match(f,/windowSize=\{5\}/);
 assert.match(f,/useMemo<ReadyMedia\[\]>/);
 assert.doesNotMatch(f,/ready\.map\(/);
 assert.match(f,/item\.image\?<Image source=\{\{uri:item\.image,cache:'default'\}\}/);
 assert.match(f,/onPress=\{\(\)=>setFocused\(index\)\}/);
});
test('HOME must not nest Familia or Notices FlatList inside its all-modules ScrollView',()=>{
 const home=read('apps/android/app/NativeMemberHome.tsx');
 assert.match(home,/active==='family'\|\|active==='notices'\s*\?<View style=\{\[styles\.root,styles\.content,styles\.familyViewport\]\}>\{content\}<\/View>/);
 assert.match(home,/<ScrollView style=\{styles\.root\} contentContainerStyle=\{styles\.content\}\s+keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator=\{false\}>\{content\}<\/ScrollView>/);
 assert.match(home,/familyViewport:\{flex:1,minHeight:0,paddingBottom:0\}/);
 assert.match(home,/active==='family'\?<NativeFamily token=\{token\} onBackHome=/);
});
test('Family stays private, modal video is only mounted on demand, BOOK unchanged',()=>{
 const f=read('apps/android/features/family/NativeFamily.tsx');
 const book=read('apps/android/features/book/NativeBook.tsx');
 const film=read('apps/android/features/shared/NativeMediaFilm.tsx');
 assert.doesNotMatch(f,/openFamilyRealtime\(|new WebSocket\(/);
 assert.match(read('apps/android/features/profile/useNativeMemberProfile.ts'),/openFamilyRealtime\(token,false/);
 assert.match(f,/lists\.directory\.load\(\(\)=>getFamilyDirectory\(token\)\)/);
 assert.match(f,/getFamilyAlbumMedia\(token,actorId\)/);
 assert.match(f,/url\.pathname\.startsWith\('\/api\/family\/media\/'\)/);
 assert.match(f,/<NativeBook token=\{token\} refreshKey=\{bookTick\} embedded/);
 assert.match(f,/chosen\?\.kind==='video'\?<NativeMediaFilm key=\{chosen\.id\} url=\{chosen\.file\}/);
 assert.match(film,/useVideoPlayer\(\{uri:url,useCaching:cacheVideo\}/);
 assert.match(film,/surfaceType="surfaceView"/);
 assert.match(book,/<WebView<object>/);
 assert.match(book,/bookContextDeliveryScript\(nativeContext\)/);
 assert.doesNotMatch(book,/injectedJavaScriptObject=/);
 assert.doesNotMatch(book,/Linking\.|Alert\.alert/);
 assert.doesNotMatch(f,/new WebSocket\(|localStorage|AsyncStorage|\.put\(/);
});

test('Unavailable storage never shows an endless album spinner or private viewer',()=>{
 const f=read('apps/android/features/family/NativeFamily.tsx');
 assert.match(f,/const mediaLoading=mediaReady&&albumSnapshot\.loading/);
 assert.match(f,/const items=mediaReady\?\(albumSnapshot\.data\?\?\[\]\):\[\]/);
 assert.match(f,/const chosen=mediaReady&&focused!==null/);
 assert.match(f,/if\(selected&&mediaReady\)/);
});

test('Album hero uses a feathered shade and a measured three-column grid separated from header',()=>{
 const f=read('apps/android/features/family/NativeFamily.tsx');
 assert.match(f,/ListHeaderComponentStyle=\{styles\.galleryHeader\}/);
 assert.match(f,/galleryHeader:\{marginBottom:12\}/);
 assert.match(f,/onLayout=\{e=>setGalleryWidth\(e\.nativeEvent\.layout\.width\)\}/);
 assert.match(f,/width:tileSize,height:tileSize/);
 const hero=f.slice(f.indexOf('<View style={styles.hero}>'),f.indexOf('ListEmptyComponent='));
 assert.match(hero,/<NativeAlbumShade\/>/);
 assert.doesNotMatch(f,/heroCaption:\{[^}]*backgroundColor/);
});

test('Notices retain a virtualized list and an independent non-nested viewport',()=>{
 const notices=read('apps/android/features/notices/NativeNotices.tsx');
 assert.match(notices,/<FlatList/);
 assert.match(notices,/onViewableItemsChanged=\{onViewableItemsChanged\}/);
 assert.match(notices,/viewableItems:ReadonlyArray<\{key:string\}>/);
 assert.match(notices,/visible=\{index<5\|\|visible\.has\(item\.id\)\} photoPool=\{photoPool\}/);
 assert.doesNotMatch(notices,/import[^\n]*ViewToken/);
});

test('Family directory owns vertical scroll, clips its actual native book and does not steal Android page turns',()=>{
 const f=read('apps/android/features/family/NativeFamily.tsx'),book=read('apps/android/features/book/NativeBook.tsx');
 assert.match(f,/\{\.\.\.\(active\|\|Platform.OS==='ios'\?albumBack.panHandlers:\{\}\)\}/);
 assert.match(f,/directoryViewport:\{overflow:'hidden'\}/);
 assert.match(f,/inlineBook:\{position:'relative',flexShrink:0,width:'100%'[^\n]*overflow:'hidden'/);
 assert.match(f,/<View collapsable=\{false\} style=\{styles.inlineBook\}/);
 assert.match(f,/<NativeBook token=\{token\} refreshKey=\{bookTick\} embedded familyInline/);
 assert.match(book,/nestedScrollEnabled=\{!familyInline\}/);
 assert.match(book,/familyInline=false/);
});


test('Android Family arbitrates book axes on the native UI thread before parent interception',()=>{
 const family=read('apps/android/features/family/NativeFamily.tsx'),wrapper=read('apps/android/features/book/FamilyBookGesture.tsx'),native=read('apps/android/modules/havana-book-gesture/android/src/main/java/expo/modules/havanabookgesture/HavanaBookGestureModule.kt');
 assert.match(family,/<FamilyBookGesture[^>]*>[\s\S]*?<NativeBook token=\{token\} refreshKey=\{bookTick\} embedded familyInline\/>[\s\S]*?<\/FamilyBookGesture>/);
 assert.match(wrapper,/requireNativeViewManager<ViewProps>\('HavanaBookGesture'\)/);
 assert.match(native,/MotionEvent\.ACTION_DOWN[\s\S]*?Axis\.PENDING[\s\S]*?requestDisallowInterceptTouchEvent\(true\)/);
 assert.match(native,/dx >= threshold && dx > dy \* 1\.15f/);
 assert.match(native,/Axis\.VERTICAL[\s\S]*?requestDisallowInterceptTouchEvent\(false\)/);
 assert.match(native,/MotionEvent\.ACTION_CANCEL/);
 assert.match(native,/override fun onDetachedFromWindow/);
});
