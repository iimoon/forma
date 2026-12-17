import type { ReactNode } from 'react'
import { DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, closestCenter } from '@dnd-kit/core'
import { SortableContext, useSortable, sortableKeyboardCoordinates, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
export function SortableSections({ids,disabled,reorder,children,onGestureChange}:{ids:string[];disabled:boolean;reorder:(ids:string[])=>void;children:ReactNode;onGestureChange?:(active:boolean)=>void}) {
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates}))
  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={()=>onGestureChange?.(true)} onDragCancel={()=>onGestureChange?.(false)} onDragEnd={({active,over})=>{onGestureChange?.(false);if(!disabled&&over&&active.id!==over.id)reorder(arrayMove(ids,ids.indexOf(String(active.id)),ids.indexOf(String(over.id))))}}><SortableContext items={ids} strategy={verticalListSortingStrategy}>{children}</SortableContext></DndContext>
}
export function SortableSection({id,disabled,children}:{id:string;disabled:boolean;children:ReactNode}) {
  const {setNodeRef,setActivatorNodeRef,attributes,listeners,transform,isDragging}=useSortable({id,disabled})
  return <li ref={setNodeRef} style={{transform:CSS.Transform.toString(transform),opacity:isDragging?0.6:undefined}}><button ref={setActivatorNodeRef} className="section-drag-handle" {...attributes} {...listeners} disabled={disabled} aria-label={`Reorder ${id}`} title="Drag to reorder, or press Space and use arrow keys">⠿</button>{children}</li>
}
