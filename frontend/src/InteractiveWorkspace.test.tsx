import { it,expect } from 'vitest';
import { render,screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { ArchitectureCanvas } from './InteractiveWorkspace';
function Demo(){const[value,setValue]=useState({nodes:[{id:'api',label:'API',type:'service',x:10,y:10},{id:'db',label:'Store',type:'database',x:200,y:10}],edges:[] as {from:string;to:string;label:string}[],notes:''});return <ArchitectureCanvas value={value} change={setValue} disabled={false}/>;}
it('moves architecture nodes with keyboard controls and connects real editable components',async()=>{
 const user=userEvent.setup();render(<Demo/>);const node=screen.getByRole('button',{name:'Move component API service'});node.focus();await user.keyboard('{ArrowRight}');expect(node).toHaveAttribute('transform','translate(20,10)');
 await user.selectOptions(screen.getByLabelText('From component'),'api');await user.selectOptions(screen.getByLabelText('To component'),'db');await user.type(screen.getByLabelText('Connection label'),'read/write');await user.click(screen.getByRole('button',{name:'Add connection'}));expect(screen.getByRole('button',{name:'Remove connection 1'})).toBeVisible();
 await user.type(screen.getByLabelText('Requirements, assumptions and trade-off notes'),'State consistency and availability assumptions.');await user.click(screen.getByRole('button',{name:'Remove Store'}));expect(screen.queryByRole('button',{name:'Remove connection 1'})).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Add connection'})).toBeDisabled();
});
