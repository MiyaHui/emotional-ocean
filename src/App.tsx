import EmotionSeaCanvas from './components/EmotionSea';
import Starfield from './components/Starfield';

export default function App() {
  return (
    <div className="fixed inset-0 overflow-hidden bg-[#0A0F1E] text-white selection:bg-transparent">
      {/* 
        This is an ambient application. No buttons, no text, no instructions.
        The child will naturally learn to interact through dragging and touching.
      */}
      <Starfield />
      <EmotionSeaCanvas />
      
      {/* Super minimal subtle overlay for the ambiance, non-interactive */}
      <div className="absolute inset-0 pointer-events-none mix-blend-overlay opacity-30 mask-radial-gradient" 
           style={{ background: 'radial-gradient(circle at center, transparent 0%, #0A0F1E 100%)'}} />
    </div>
  );
}
