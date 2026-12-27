import { layerStyle } from '../story-design'
import { RichText } from './ui'

// Textes d'une story, posés sur un parent `.story-frame`.
export function StoryLayers({ layers, links = false, selected }) {
  return layers.map((layer, i) => (
    <div key={layer.id ?? i} data-layer={layer.id} className={`story-layer ${selected && selected === layer.id ? 'on' : ''}`} style={layerStyle(layer)}>
      {layer.text.trim() ? <RichText text={layer.text.trim()} links={links} /> : <span className="rich empty">Texte</span>}
    </div>
  ))
}
